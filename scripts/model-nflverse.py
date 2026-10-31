#!/usr/bin/env python3
"""Offline, local-only NFLverse serving publication. No package installs or network I/O.

Run with the Python environment from scripts/requirements-nflverse.txt:
  .tooling-verification/nflreadpy-venv/bin/python -B scripts/model-nflverse.py

Each publication is an immutable directory with my_db.duckdb, validation.json,
TABLES.md and HANDOFF.md. CURRENT.json changes by atomic rename only AFTER the
closed database passes validation. Failed builds never change CURRENT.json.
Old publications remain available; rerunning the same inputs is idempotent.
Raw variants and metadata are PRIVATE, including CC-BY-SA and unverified rights.
Only football_staging/football_analytics are intended for app serving. Upload is
a separate explicit operation (scripts/publish-nflverse.py). No MotherDuck extension is loaded.
"""
from __future__ import annotations

import argparse
import collections
import datetime as dt
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import sys
import uuid

import nflverse_enrichment as enrichment

ROOT = Path(__file__).resolve().parents[1]
RAW_FORMAT_VERSION = 2
CORE = {"schedules", "teams", "players", "rosters", "stats_player", "stats_team", "pbp"}
# Verified 2026-10-31 against the public ESPN teams endpoint. These are NOT the
# NFL/GSIS team_id column in teams_colors_logos. Relocations retain franchise IDs.
TEAM_IDS = {
    "ARI": "22", "ATL": "1", "BAL": "33", "BUF": "2", "CAR": "29",
    "CHI": "3", "CIN": "4", "CLE": "5", "DAL": "6", "DEN": "7",
    "DET": "8", "GB": "9", "HOU": "34", "IND": "11", "JAX": "30",
    "KC": "12", "LV": "13", "LAC": "24", "LAR": "14", "MIA": "15",
    "MIN": "16", "NE": "17", "NO": "18", "NYG": "19", "NYJ": "20",
    "PHI": "21", "PIT": "23", "SF": "25", "SEA": "26", "TB": "27",
    "TEN": "10", "WSH": "28", "WAS": "28", "LA": "14", "STL": "14",
    "OAK": "13", "SD": "24", "JAC": "30",
}
TEAM_SOURCE = "https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams?limit=100"
# Explicit additive components only. No rates, percentages, longest, EPA, or
# REG+POST summary variants are added to observed weekly totals.
METRICS = [
    ("passing", "completions", "completions"),
    ("passing", "passingAttempts", "attempts"),
    ("passing", "passingYards", "passing_yards"),
    ("passing", "passingTouchdowns", "passing_tds"),
    ("passing", "interceptions", "passing_interceptions"),
    ("passing", "sacksTaken", "sacks_suffered"),
    ("passing", "sackYardsLost", "sack_yards_lost"),
    ("rushing", "rushingAttempts", "carries"),
    ("rushing", "rushingYards", "rushing_yards"),
    ("rushing", "rushingTouchdowns", "rushing_tds"),
    ("receiving", "receptions", "receptions"),
    ("receiving", "receivingTargets", "targets"),
    ("receiving", "receivingYards", "receiving_yards"),
    ("receiving", "receivingTouchdowns", "receiving_tds"),
    ("fumbles", "fumbles", "fumbles_total"),
    ("fumbles", "fumblesLost", "fumbles_lost_total"),
    ("defensive", "soloTackles", "def_tackles_solo"),
    ("defensive", "tacklesForLoss", "def_tackles_for_loss"),
    ("defensive", "sacks", "def_sacks"),
    ("defensive", "QBHits", "def_qb_hits"),
    ("defensive", "defensiveInterceptions", "def_interceptions"),
    ("defensive", "interceptionYards", "def_interception_yards"),
    ("defensive", "passesDefended", "def_pass_defended"),
    ("defensive", "defensiveTouchdowns", "def_tds"),
    ("kicking", "fieldGoalsMade", "fg_made"),
    ("kicking", "fieldGoalAttempts", "fg_att"),
    ("kicking", "extraPointsMade", "pat_made"),
    ("kicking", "extraPointAttempts", "pat_att"),
    ("punting", "punts", "pt_att"),
    ("punting", "puntYards", "pt_yards"),
    ("punting", "puntsInside20", "pt_inside_20"),
    ("returns", "kickReturns", "kickoff_returns"),
    ("returns", "kickReturnYards", "kickoff_return_yards"),
    ("returns", "puntReturns", "punt_returns"),
    ("returns", "puntReturnYards", "punt_return_yards"),
]
NULL_STATS = ["games", "passingYards", "passingTds", "interceptions", "rushingYards",
              "rushingTds", "receivingYards", "receivingTds", "receptions", "targets",
              "fantasyPoints", "rating"]


def q(value):
    return "'" + str(value).replace("'", "''") + "'"


def ident(value):
    return '"' + value.replace('"', '""') + '"'


def sha(path):
    with Path(path).open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def variant(record):
    # Keep all-years and year-specific files DISTINCT, and never combine different
    # releases, family aliases, stat grains, positions, or opportunity versions.
    stem = re.sub(r"(?<!\d)(?:19|20)\d{2}(?!\d)", "year", Path(record["name"]).stem)
    return re.sub(r"[^a-z0-9_]+", "_", "__".join(
        [record["repository"], record["family"], stem]).lower())


def raw_table_fingerprints(records):
    grouped = collections.defaultdict(list)
    for record in records:
        for output in record["outputs"]:
            grouped[variant(record)].append([record["id"], output["path"], output["sha256"], output["bytes"], output["rows"]])
    return {name: hashlib.sha256(json.dumps({"format": RAW_FORMAT_VERSION, "files": sorted(files)},sort_keys=True).encode()).hexdigest()
            for name,files in grouped.items()}


def log(message):
    print(message, flush=True)


def contract_sql():
    source = (ROOT / "src/lib/football/sql.ts").read_text()
    additive = re.findall(r'"([A-Za-z]+)"', source.split("export const ADDITIVE_KEYS = [")[1].split("] as const")[0])
    bindings = {"RAW": '"my_db"."football_raw"', "STAGE": '"my_db"."football_staging"',
                "ANALYTICS": '"my_db"."football_analytics"', "additive": ",".join(map(q, additive))}
    def expand(text):
        for key, value in bindings.items():
            text = text.replace("${" + key + "}", value)
        if "${" in text:
            raise ValueError("Unrecognized app SQL interpolation; review contract")
        return text
    ddl_text = source.split("export const DDL = [")[1].split("\n];")[0]
    ddl = [expand(s) for s in re.findall(r"`([^`]+)`", ddl_text) if "${s}" not in s]
    model_text = source.split("export const MODELS = [")[1].split("\n];")[0]
    models = [expand(s) for s in re.findall(r"`([^`]+)`", model_text)]
    validation = expand(source.split("export const VALIDATE_SQL = `")[1].split("`;")[0])
    if len(ddl) < 20 or len(models) < 10:
        raise ValueError("App SQL extraction failed closed")
    return ddl, models, validation


def dict_rows(db, sql):
    cur = db.execute(sql)
    names = [d[0] for d in cur.description]
    return [dict(zip(names, row)) for row in cur.fetchall()]


def check(db, label, sql, results):
    try:
        failures = db.execute(sql).fetchone()[0]
    except Exception as exc:
        raise RuntimeError(f"Validation query failed: {label}") from exc
    results[label] = int(failures)
    if failures:
        raise ValueError(f"Validation {label}: {failures} failures")


def metric_json(team=False):
    # A category is present when at least one observed component is nonzero.
    # Preserve observed zero components WITHIN that category, not invented
    # zero passing seasons for defensive players. Team rows retain all components.
    categories = collections.defaultdict(list)
    for cat, key, column in METRICS:
        categories[cat].append(column)
    parts = []
    for cat, key, column in METRICS:
        activity = "TRUE" if team else "(" + " OR ".join(
            f"coalesce(s.{c},0)<>0" for c in categories[cat]) + ")"
        parts.append(f"CASE WHEN s.{column} IS NOT NULL AND {activity} THEN "
                     f"json_object('category',{q('team' if team else cat)},'key',{q(key)},"
                     f"'label',{q(key)},'value',s.{column}::DOUBLE,'displayValue',s.{column}::VARCHAR) END")
    return "to_json(list_filter([" + ",".join(parts) + "], x -> x IS NOT NULL))"


def player_json():
    return "json_object('id',id,'name',coalesce(name,'Unknown player'),'position',coalesce(position,'UNK')," \
        "'team',team_id,'jersey',jersey,'height',height,'weight',weight,'college',college," \
        "'headshot',headshot,'status',status,'season',season," + ",".join(q(k) + ",NULL" for k in NULL_STATS) + ")"


def land_raw(db, records, raw_root, results):
    db.execute("CREATE SCHEMA nflverse_raw; CREATE SCHEMA nflverse_meta")
    db.execute("CREATE TABLE nflverse_meta.assets(asset_id VARCHAR PRIMARY KEY, repository VARCHAR, family VARCHAR, "
               "variant VARCHAR, rows BIGINT, license JSON, source_url VARCHAR, retrieved_at TIMESTAMPTZ, record JSON)")
    db.execute("CREATE TABLE nflverse_meta.files(path VARCHAR PRIMARY KEY, asset_id VARCHAR, rows BIGINT, "
               "bytes BIGINT, sha256 VARCHAR)")
    groups = collections.defaultdict(list)
    assets, files, paths = [], [], set()
    for record in records:
        table = variant(record)
        groups[table].append(record)
        assets.append((record["id"], record["repository"], record["family"], table, record["rows"],
                       json.dumps(record["license"]), record["url"],
                       record["retrievals"][0]["retrieved_at"], json.dumps(record)))
        for output in record["outputs"]:
            path = (raw_root / output["path"]).resolve()
            if not path.is_relative_to(raw_root) or path in paths:
                raise ValueError(f"Escaped or repeated manifest path: {path}")
            paths.add(path)
            if path.stat().st_size != output["bytes"] or sha(path) != output["sha256"]:
                raise ValueError(f"Parquet integrity failure: {path}")
            files.append((output["path"], record["id"], output["rows"], output["bytes"], output["sha256"]))
    db.executemany("INSERT INTO nflverse_meta.assets VALUES (?,?,?,?,?,?,?,?,?)", assets)
    db.executemany("INSERT INTO nflverse_meta.files VALUES (?,?,?,?,?)", files)
    db.execute("CREATE TABLE nflverse_meta.metadata_files(path VARCHAR PRIMARY KEY, sha256 VARCHAR, content VARCHAR)")
    license_paths = sorted(p for p in (raw_root / "metadata").iterdir() if "license" in p.name.lower() and p.is_file())
    for path in [p for p in [raw_root / "HANDOFF.md", *license_paths] if p.exists()]:
        db.execute("INSERT INTO nflverse_meta.metadata_files VALUES (?,?,?)",
                   [str(path.relative_to(raw_root)), sha(path), path.read_text()])
    for table, members in sorted(groups.items()):
        file_list = [str((raw_root / output["path"]).resolve()) for r in members for output in r["outputs"]]
        db.execute(f"CREATE TABLE nflverse_raw.{ident(table)} AS SELECT p.* EXCLUDE(filename), "
                   "f.asset_id AS _asset_id, f.path AS _source_path "
                   f"FROM read_parquet([{','.join(map(q,file_list))}], union_by_name=true, "
                   f"hive_partitioning=false, filename=true) p JOIN nflverse_meta.files f ON p.filename={q(str(raw_root) + '/')}||f.path")
        check(db, f"raw_asset_counts:{table}", f"SELECT count(*) FROM (SELECT a.asset_id FROM "
              f"nflverse_meta.assets a LEFT JOIN nflverse_raw.{ident(table)} r ON r._asset_id=a.asset_id "
              f"WHERE a.variant={q(table)} GROUP BY a.asset_id,a.rows HAVING count(r._asset_id)<>a.rows)", results)
        check(db, f"raw_file_counts:{table}", f"SELECT count(*) FROM (SELECT f.path FROM nflverse_meta.files f "
              f"JOIN nflverse_meta.assets a USING(asset_id) LEFT JOIN nflverse_raw.{ident(table)} r ON r._source_path=f.path "
              f"WHERE a.variant={q(table)} GROUP BY f.path,f.rows HAVING count(r._source_path)<>f.rows)", results)
        log(f"raw {table}: {sum(r['rows'] for r in members):,}")
    return groups


def build_serving(db, records, run_id, results):
    ddl, models, app_validation = contract_sql()
    for schema in ["football_raw", "football_staging", "football_analytics"]:
        db.execute(f"CREATE SCHEMA {schema}")
    for statement in ddl:
        db.execute(statement)
    selected = {}
    for family in CORE:
        members = [r for r in records if r["repository"] == "nflverse-data" and r["family"] == family
                   and (family not in {"stats_player", "stats_team"} or "_week_" in r["name"])]
        variants = {variant(r) for r in members}
        if len(variants) != 1 or any(r["license"]["id"] != "CC-BY-4.0" for r in members):
            raise ValueError(f"Ambiguous/non-CC-BY serving inputs: {family}")
        selected[family] = next(iter(variants))
        db.execute(f"CREATE TEMP VIEW {family} AS SELECT * FROM nflverse_raw.{ident(selected[family])}")
    db.execute("CREATE TABLE nflverse_meta.serving_inputs(family VARCHAR, variant VARCHAR, license VARCHAR)")
    db.executemany("INSERT INTO nflverse_meta.serving_inputs VALUES (?,?, 'CC-BY-4.0')", list(selected.items()))
    db.execute("CREATE TABLE nflverse_meta.team_crosswalk(abbreviation VARCHAR PRIMARY KEY, espn_id VARCHAR, source_url VARCHAR)")
    db.executemany("INSERT INTO nflverse_meta.team_crosswalk VALUES (?,?,?)", [(a,i,TEAM_SOURCE) for a,i in TEAM_IDS.items()])
    db.execute("CREATE TEMP MACRO espn(v) AS CASE WHEN regexp_full_match(v::VARCHAR,'[0-9]{1,12}') "
               "AND try_cast(v AS BIGINT)>0 THEN try_cast(v AS BIGINT)::VARCHAR END")
    db.execute("CREATE TEMP MACRO playerid(v) AS CASE WHEN regexp_full_match(v::VARCHAR,'00-[0-9]{7}') THEN v::VARCHAR END")
    db.execute("CREATE TEMP MACRO teamid(v) AS (SELECT espn_id FROM nflverse_meta.team_crosswalk WHERE abbreviation=v)")
    db.execute("CREATE TEMP MACRO stype(v) AS CASE WHEN v='REG' THEN 2 WHEN v='PRE' THEN 1 ELSE 3 END")
    db.execute("CREATE TABLE nflverse_meta.identity_candidates AS SELECT DISTINCT gsis_id,espn(espn_id) AS espn_id "
               "FROM (SELECT gsis_id,espn_id FROM players UNION ALL SELECT gsis_id,espn_id FROM rosters) "
               "WHERE gsis_id IS NOT NULL AND espn(espn_id) IS NOT NULL")
    db.execute("CREATE TABLE nflverse_meta.player_crosswalk AS WITH a AS (SELECT gsis_id,min(espn_id) AS espn_id "
               "FROM nflverse_meta.identity_candidates GROUP BY gsis_id HAVING count(DISTINCT espn_id)=1), "
               "b AS (SELECT espn_id FROM nflverse_meta.identity_candidates GROUP BY espn_id HAVING count(DISTINCT gsis_id)=1) "
               "SELECT a.* FROM a JOIN b USING(espn_id)")
    db.execute("CREATE TABLE nflverse_meta.exclusions(kind VARCHAR, season INTEGER, entity_id VARCHAR, reason VARCHAR, rows BIGINT)")
    db.execute("CREATE TABLE nflverse_meta.espn_identity_gaps AS SELECT 'player_identity' AS kind,NULL::INTEGER AS season,p.gsis_id AS entity_id,"
               "CASE WHEN count(c.espn_id)=0 THEN 'no_espn_alias' ELSE 'ambiguous_crosswalk' END AS reason,1 AS rows "
               "FROM players p LEFT JOIN nflverse_meta.player_crosswalk x USING(gsis_id) "
               "LEFT JOIN nflverse_meta.identity_candidates c USING(gsis_id) WHERE x.espn_id IS NULL GROUP BY p.gsis_id")
    db.execute("CREATE TEMP TABLE schedule AS SELECT s.*,s.game_id AS id,stype(game_type) AS season_type,"
               "teamid(home_team) AS home_id,teamid(away_team) AS away_id FROM schedules s")
    check(db, "schedule_unique", "SELECT count(*) FROM (SELECT game_id FROM schedule GROUP BY game_id HAVING count(*)>1)", results)
    db.execute("CREATE TABLE nflverse_meta.game_identity_collisions AS SELECT s.* FROM schedule s JOIN "
               "(SELECT id FROM schedule WHERE id IS NOT NULL GROUP BY id HAVING count(*)>1) c USING(id)")
    db.execute("INSERT INTO nflverse_meta.exclusions SELECT 'game',season,game_id,'ambiguous_serving_game_id',1 "
               "FROM nflverse_meta.game_identity_collisions")
    db.execute("INSERT INTO nflverse_meta.exclusions SELECT 'game',season,game_id,'missing_nflverse_game_or_team_id',1 "
               "FROM schedule WHERE id IS NULL OR home_id IS NULL OR away_id IS NULL")
    db.execute("CREATE TEMP TABLE games AS SELECT *,json_object('id',id,'season',season,'week',week,"
               "'seasonType',CASE WHEN season_type=2 THEN 'REG' WHEN season_type=1 THEN 'PRE' ELSE 'POST' END,"
               "'date',CASE WHEN gametime IS NOT NULL THEN strftime(try_cast(gameday||' '||gametime AS TIMESTAMP) "
               "AT TIME ZONE 'America/New_York' AT TIME ZONE 'UTC','%Y-%m-%dT%H:%M:%SZ') ELSE gameday END,"
               "'awayTeam',away_id,'homeTeam',home_id,'awayScore',away_score,'homeScore',home_score,"
               "'completed',home_score IS NOT NULL AND away_score IS NOT NULL,"
               "'status',CASE WHEN home_score IS NOT NULL AND away_score IS NOT NULL THEN 'Final' ELSE 'Scheduled / result unavailable' END) AS payload "
               "FROM schedule WHERE id IS NOT NULL AND home_id IS NOT NULL AND away_id IS NOT NULL")
    # Game-backed team seasons; historical roster teams are added separately below.
    db.execute("CREATE TEMP TABLE team_seasons AS SELECT season,home_team AS abbr FROM games UNION SELECT season,away_team FROM games")
    db.execute("INSERT INTO football_staging.teams SELECT teamid(t.abbr),t.season,"
               "json_object('id',teamid(t.abbr),'name',r.team_name,'abbreviation',t.abbr,'conference',r.team_conf,"
               "'division',r.team_division,'logo',r.team_logo_espn,'color',r.team_color,'alternateColor',r.team_color2) "
               "FROM team_seasons t JOIN teams r ON r.team_abbr=t.abbr "
               "QUALIFY row_number() OVER(PARTITION BY t.season,teamid(t.abbr) ORDER BY t.abbr)=1")
    # The source table is one row/player/game/team. Any violation blocks publication;
    # do not silently row_number away potentially legitimate conflicting statistics.
    for family, key in [("stats_player", "game_id,player_id,team"), ("stats_team", "game_id,team")]:
        check(db, family + "_grain", f"SELECT count(*) FROM (SELECT {key} FROM {family} GROUP BY {key} HAVING count(*)>1)", results)
    db.execute("CREATE TEMP TABLE player_games AS SELECT s.*,playerid(s.player_id) AS id,teamid(s.team) AS team_id,g.id AS serving_game_id "
               "FROM stats_player s LEFT JOIN nflverse_meta.player_crosswalk x ON x.gsis_id=s.player_id "
               "LEFT JOIN games g ON g.game_id=s.game_id")
    db.execute("INSERT INTO nflverse_meta.exclusions SELECT 'player_game',season,coalesce(player_id,'NULL'),"
               "CASE WHEN id IS NULL THEN 'missing_native_player_id' WHEN serving_game_id IS NULL THEN 'no_serving_schedule' "
               "ELSE 'unmapped_team' END,count(*) FROM player_games "
               "WHERE id IS NULL OR serving_game_id IS NULL OR team_id IS NULL GROUP BY ALL")
    db.execute("CREATE TEMP TABLE latest_player_game AS SELECT * FROM player_games WHERE id IS NOT NULL AND serving_game_id IS NOT NULL "
               "QUALIFY row_number() OVER(PARTITION BY season,id ORDER BY week DESC,game_id DESC,team)=1")
    enrichment.prepare(db)
    enrichment.build_players(db, player_json)
    db.execute("INSERT INTO football_staging.game_players SELECT s.serving_game_id,s.season,stype(s.season_type),s.id,s.team_id,"
               "json_merge_patch(p.payload,json_object('team',s.team_id))," + metric_json() + " FROM player_games s "
               "JOIN football_staging.players p ON p.id=s.id AND p.season=s.season WHERE s.serving_game_id IS NOT NULL AND s.team_id IS NOT NULL")
    db.execute("INSERT INTO football_staging.game_teams SELECT g.id,s.season,stype(s.season_type),teamid(s.team)," + metric_json(True) +
               " FROM stats_team s JOIN games g ON g.game_id=s.game_id WHERE teamid(s.team) IS NOT NULL")
    db.execute("INSERT INTO nflverse_meta.exclusions SELECT 'team_game',s.season,s.game_id||':'||s.team,'no_serving_schedule_or_team',1 "
               "FROM stats_team s LEFT JOIN games g ON g.game_id=s.game_id WHERE g.id IS NULL OR teamid(s.team) IS NULL")
    enrichment.add_snaps(db)
    # Play IDs are source play IDs, not athlete/game identities; game_id scopes them.
    # Retain source score columns in private raw. Serve the authoritative schedule
    # result and flag disagreement rather than fill missing final scores with zero.
    check(db, "pbp_play_grain", "SELECT count(*) FROM (SELECT game_id,play_id FROM pbp GROUP BY ALL HAVING count(*)>1)", results)
    db.execute("CREATE TEMP TABLE plays AS SELECT p.game_id,p.play_id,p.\"desc\" AS text,try_cast(p.qtr AS INTEGER) AS period,p.time AS clock,"
               "coalesce(p.touchdown=1 OR p.field_goal_result='made' OR p.extra_point_result='good' OR "
               "p.two_point_conv_result='success' OR p.safety=1 OR p.defensive_two_point_conv=1 OR p.defensive_extra_point_conv=1,false) AS scoring_play,"
               "row_number() OVER(PARTITION BY p.game_id ORDER BY p.play_id) AS rn "
               "FROM pbp p JOIN games g ON p.game_id=g.game_id WHERE p.play_id IS NOT NULL AND coalesce(p.play_deleted,0)<>1")
    db.execute("CREATE TABLE nflverse_meta.play_coverage AS SELECT g.id AS game_id,g.game_id AS nflverse_game_id,g.season,"
               "count(p.play_id) AS source_plays,least(count(p.play_id),1000) AS served_plays,count(p.play_id)>1000 AS capped "
               "FROM games g LEFT JOIN plays p ON p.game_id=g.game_id GROUP BY ALL")
    db.execute("INSERT INTO nflverse_meta.exclusions SELECT 'play_cap',season,nflverse_game_id,'bounded_first_1000_chronological_plays',"
               "source_plays-served_plays FROM nflverse_meta.play_coverage WHERE capped")
    db.execute("CREATE TEMP TABLE sources AS WITH inputs AS (SELECT g.season,a.asset_id FROM (SELECT DISTINCT season FROM games) g "
               "JOIN nflverse_meta.assets a ON a.repository='nflverse-data' JOIN nflverse_meta.serving_inputs i ON i.variant=a.variant "
               "WHERE a.family IN ('players','teams','schedules') OR json_contains(a.record->'seasons',to_json(g.season)) "
               "UNION SELECT season,asset_id FROM nflverse_meta.biography_provenance UNION SELECT season,_asset_id FROM snap_metrics) "
               "SELECT i.season,to_json(list(DISTINCT json_object('name','nflverse '||a.family,'url',a.source_url,'retrievedAt',a.retrieved_at::VARCHAR,'rows',a.rows,"
               "'license','CC-BY-4.0; attribution: nflverse and original sources in retained release metadata. Images retain third-party rights.'))) payload "
               "FROM inputs i JOIN nflverse_meta.assets a USING(asset_id) GROUP BY i.season")
    seasons = [r[0] for r in db.execute("SELECT season FROM games UNION SELECT season FROM football_staging.players ORDER BY season").fetchall()]
    for season in seasons:
        log(f"profiles + app models: {season}")
        db.execute(f"INSERT INTO football_staging.games WITH pp AS (SELECT p.game_id,"
                   "to_json(list(json_object('id',p.play_id::BIGINT::VARCHAR,'text',coalesce(p.text,''),'period',p.period,"
                   "'clock',p.clock,'scoringPlay',p.scoring_play) ORDER BY p.play_id)) AS payload "
                   f"FROM plays p JOIN games g ON p.game_id=g.game_id WHERE g.season={season} AND p.rn<=1000 GROUP BY p.game_id), "
                   "ps AS (SELECT game_id,to_json(list(json_object('player',payload,'metrics',metrics) ORDER BY team_id,player_id)) AS payload "
                   f"FROM football_staging.game_players WHERE season={season} GROUP BY game_id), "
                   "ts AS (SELECT game_id,to_json(list(json_object('teamId',team_id,'metrics',metrics) ORDER BY team_id)) AS payload "
                   f"FROM football_staging.game_teams WHERE season={season} GROUP BY game_id) "
                   "SELECT g.id,g.season,g.season_type,g.home_score IS NOT NULL AND g.away_score IS NOT NULL,"
                   "ps.payload IS NOT NULL OR ts.payload IS NOT NULL,pp.payload IS NOT NULL,g.payload,"
                   "json_object('game',g.payload,'teams',json_array(h.payload,a.payload),'playerStats',coalesce(ps.payload,'[]'::JSON),"
                   "'teamStats',coalesce(ts.payload,'[]'::JSON),'plays',coalesce(pp.payload,'[]'::JSON),'sources',src.payload),"
                   "(SELECT max(retrieved_at) FROM nflverse_meta.assets WHERE repository='nflverse-data' AND family IN "
                   "('schedules','teams','players','rosters','stats_player','stats_team','pbp')) "
                   "FROM games g JOIN football_staging.teams h ON h.id=g.home_id AND h.season=g.season "
                   "JOIN football_staging.teams a ON a.id=g.away_id AND a.season=g.season "
                   "LEFT JOIN pp ON pp.game_id=g.game_id LEFT JOIN ps ON ps.game_id=g.id LEFT JOIN ts ON ts.game_id=g.id "
                   f"JOIN sources src ON src.season=g.season WHERE g.season={season}")
        for model in models:
            db.execute(model, [season] if "$1" in model else None)
    # json_merge_patch in the shared model deletes null keys. Reconstitute required
    # nullable NflPlayer statistics explicitly so direct JSON consumers also conform.
    fields = ["id", "name", "position", "team", "jersey", "height", "weight", "college", "headshot", "status", "season"] + NULL_STATS
    db.execute("UPDATE football_analytics.players SET payload=json_object(" + ",".join(q(k) + ",payload->" + q(k) for k in fields) + ")")
    # Coverage is about observed schedule/boxes/plays, not claimed complete seasons.
    # PRE and unpublished POST are unavailable with expected=NULL, not zero.
    db.execute("INSERT INTO football_staging.coverage WITH counts AS (SELECT s.season,s.season_type,count(*) AS expected,"
               "count(g.id) AS imported,count(*) FILTER(WHERE g.has_boxscore) AS boxes,count(*) FILTER(WHERE g.has_plays) AS plays "
               "FROM schedule s LEFT JOIN football_staging.games g ON g.id=s.id GROUP BY 1,2), "
               "scope AS (SELECT DISTINCT season,t AS season_type FROM football_staging.players CROSS JOIN unnest([1,2,3]) u(t)) "
               "SELECT s.season,s.season_type,CASE WHEN c.expected IS NULL THEN 'unavailable' WHEN c.imported=c.expected "
               "AND c.boxes=c.expected AND c.plays=c.expected THEN 'complete' ELSE 'partial' END,c.expected,coalesce(c.imported,0),"
               "coalesce(c.boxes,0),coalesce(c.plays,0),current_timestamp FROM scope s LEFT JOIN counts c USING(season,season_type)")
    db.execute("INSERT INTO football_staging.capabilities SELECT season,id,'player_stats',CASE WHEN has_boxscore THEN 'available' ELSE 'unavailable' END,"
               "observed_at FROM football_staging.games UNION ALL SELECT season,id,'plays',CASE WHEN has_plays THEN 'available' ELSE 'unavailable' END,"
               "observed_at FROM football_staging.games")
    db.execute("INSERT INTO football_staging.validations SELECT ?,coalesce(season,0),'NFLVERSE_EXCLUSION','warning',coalesce(entity_id,''),"
               "kind||': '||reason||' ('||rows::VARCHAR||' rows)' FROM nflverse_meta.exclusions", [run_id])
    db.execute("INSERT INTO football_staging.validations SELECT ?,g.season,'SCORE_DISAGREEMENT','warning',g.id,"
               "'PBP final score differs from schedule; schedule retained' FROM games g JOIN "
               "(SELECT game_id,max(home_score) AS hs,max(away_score) AS aws FROM pbp GROUP BY game_id) p USING(game_id) "
               "WHERE (g.home_score IS NOT NULL AND p.hs IS NOT NULL AND g.home_score<>p.hs) "
               "OR (g.away_score IS NOT NULL AND p.aws IS NOT NULL AND g.away_score<>p.aws)", [run_id])
    db.execute("INSERT INTO football_raw.documents SELECT ?,source_url,retrieved_at,sha256(record::VARCHAR),200,record FROM nflverse_meta.assets", [run_id])
    db.execute("INSERT INTO football_raw.runs SELECT ?,min(retrieved_at),current_timestamp,count(*),"
               "(SELECT count(*) FROM football_staging.games) FROM nflverse_meta.assets", [run_id])
    for table, comment in {
        "football_raw.documents": "Private NFLverse manifest observations, NOT ESPN HTTP payloads. Exact hashes/licenses retained in each record and nflverse_meta.",
        "football_staging.coverage": "NFLverse schedule, weekly-stat and PBP coverage; complete means all published scheduled games have boxes/plays, not final season completeness or complete athlete identity coverage.",
        "football_analytics.player_metrics": "Observed additive canonical NFLverse WEEK stats only, by season/type/GSIS athlete/category/key. Missing identities excluded and audited; not complete careers.",
        "football_analytics.team_boxscore_metrics": "Canonical NFLverse WEEK team totals only; no overlapping summary variants. Additive fields only.",
    }.items():
        db.execute(f"COMMENT ON TABLE {table} IS {q(comment)}")
    enrichment.enrich(db)
    enrichment.finalize(db, results)
    check(db, "app_VALIDATE_SQL", app_validation, results)
    return seasons


def validate(db, results):
    grains = {
        "football_staging.teams": "season,id", "football_staging.players": "season,id",
        "football_staging.game_teams": "game_id,team_id", "football_staging.game_players": "game_id,player_id,team_id",
        "football_staging.coverage": "season,season_type", "football_analytics.players": "season,id",
        "football_analytics.player_metrics": "season,season_type,player_id,category,key",
        "football_analytics.team_metrics": "season,season_type,team_id",
        "football_analytics.team_boxscore_metrics": "season,season_type,team_id,key",
        "football_analytics.player_aliases": "alias_id",
        "football_analytics.game_aliases": "alias_id",
        "football_analytics.player_enrichment": "season,player_id",
        "football_analytics.season_catalog": "season",
        "football_analytics.team_players": "season,team_id,player_id",
    }
    for table, key in grains.items():
        check(db, "unique:" + table, f"SELECT count(*) FROM (SELECT {key} FROM {table} GROUP BY {key} HAVING count(*)>1)", results)
    queries = {
        "all_schedule_games_served": "SELECT abs((SELECT count(*) FROM games)-(SELECT count(*) FROM football_staging.games))",
        "player_week_rows_accounted": "SELECT abs((SELECT count(*) FROM stats_player)-(SELECT count(*) FROM nflverse_meta.game_player_inputs WHERE source_kind='weekly_stats')-(SELECT coalesce(sum(rows),0) FROM nflverse_meta.exclusions WHERE kind='player_game'))",
        "team_week_rows_accounted": "SELECT abs((SELECT count(*) FROM stats_team)-(SELECT count(*) FROM football_staging.game_teams)-(SELECT coalesce(sum(rows),0) FROM nflverse_meta.exclusions WHERE kind='team_game'))",
        "weekly_schedule_context": "SELECT count(*) FROM player_games p JOIN games g ON g.id=p.serving_game_id WHERE p.season<>g.season OR p.week<>g.week OR stype(p.season_type)<>g.season_type",
        "passing_source_reconciliation": "SELECT count(*) FROM (SELECT s.season,s.id,sum(s.passing_yards) AS yards FROM player_games s JOIN football_staging.game_players p ON p.game_id=s.serving_game_id AND p.player_id=s.id AND p.team_id=s.team_id WHERE s.season_type='REG' GROUP BY s.season,s.id) s JOIN football_analytics.player_metrics m ON m.season=s.season AND m.player_id=s.id AND m.season_type=2 AND m.category='passing' AND m.key='passingYards' WHERE s.yards IS DISTINCT FROM m.value",
        "rushing_source_reconciliation": "SELECT count(*) FROM (SELECT s.season,s.id,sum(s.rushing_yards) AS yards FROM player_games s JOIN football_staging.game_players p ON p.game_id=s.serving_game_id AND p.player_id=s.id AND p.team_id=s.team_id WHERE s.season_type='REG' GROUP BY s.season,s.id) s JOIN football_analytics.player_metrics m ON m.season=s.season AND m.player_id=s.id AND m.season_type=2 AND m.category='rushing' AND m.key='rushingYards' WHERE s.yards IS DISTINCT FROM m.value",
        "team_passing_source_reconciliation": "SELECT count(*) FROM (SELECT s.season,stype(s.season_type) AS season_type,teamid(s.team) AS team_id,sum(s.passing_yards) AS yards FROM stats_team s JOIN games g ON g.game_id=s.game_id WHERE teamid(s.team) IS NOT NULL GROUP BY 1,2,3) s FULL OUTER JOIN (SELECT * FROM football_analytics.team_boxscore_metrics WHERE key='passingYards') m ON m.season=s.season AND m.season_type=s.season_type AND m.team_id=s.team_id WHERE s.yards IS DISTINCT FROM m.value",
        "game_player_season_join": "SELECT count(*) FROM football_staging.game_players p LEFT JOIN football_staging.games g ON g.id=p.game_id AND g.season=p.season AND g.season_type=p.season_type WHERE g.id IS NULL",
        "game_player_dimension_join": "SELECT count(*) FROM football_staging.game_players p LEFT JOIN football_analytics.players a ON a.id=p.player_id AND a.season=p.season WHERE a.id IS NULL",
        "game_player_team_membership": "SELECT count(*) FROM football_staging.game_players p JOIN football_staging.games g ON g.id=p.game_id WHERE p.team_id NOT IN (g.payload->>'homeTeam',g.payload->>'awayTeam')",
        "game_team_membership": "SELECT count(*) FROM football_staging.game_teams p LEFT JOIN football_staging.games g ON g.id=p.game_id AND g.season=p.season AND g.season_type=p.season_type WHERE g.id IS NULL OR p.team_id NOT IN (g.payload->>'homeTeam',g.payload->>'awayTeam')",
        "player_team_join": "SELECT count(*) FROM football_analytics.players p LEFT JOIN football_staging.teams t ON t.id=p.team_id AND t.season=p.season WHERE p.team_id IS NOT NULL AND t.id IS NULL",
        "real_player_ids": "SELECT count(*) FROM football_analytics.players WHERE NOT regexp_full_match(id,'(00-[0-9]{7}|espn-[0-9]{1,12}|pfr-[A-Za-z0-9]{1,20}|roster-[a-f0-9]{20})')",
        "real_game_ids": "SELECT count(*) FROM football_staging.games WHERE NOT regexp_full_match(id,'[0-9]{4}_[0-9]{2}_[A-Z]{2,3}_[A-Z]{2,3}')",
        "team_colors": "SELECT count(*) FROM football_staging.teams WHERE NOT starts_with(id,'historical-') AND NOT coalesce(regexp_full_match(payload->>'color','#[0-9A-Fa-f]{6}') AND regexp_full_match(payload->>'alternateColor','#[0-9A-Fa-f]{6}'),false)",
        "dataset_player_cap": "SELECT count(*) FROM (SELECT season FROM football_analytics.players GROUP BY season HAVING count(*)>4000)",
        "dataset_team_cap": "SELECT count(*) FROM (SELECT season FROM football_staging.teams GROUP BY season HAVING count(*)>64)",
        "dataset_game_cap": "SELECT count(*) FROM (SELECT season FROM football_staging.games GROUP BY season HAVING count(*)>600)",
        "team_player_cap": "SELECT count(*) FROM (SELECT season,team_id FROM football_analytics.players GROUP BY ALL HAVING count(*)>200)",
        "player_game_cap": "SELECT count(*) FROM (SELECT season,player_id FROM football_staging.game_players GROUP BY ALL HAVING count(*)>40)",
        "profile_caps": "SELECT count(*) FROM football_staging.games WHERE json_array_length(profile->'plays')>1000 OR json_array_length(profile->'playerStats')>200 OR json_array_length(profile->'teams')<>2 OR json_array_length(profile->'teamStats')>2",
        "profile_embedded_game": "SELECT count(*) FROM football_staging.games WHERE (profile->'game')::VARCHAR<>payload::VARCHAR",
        "profile_stat_counts": "SELECT count(*) FROM football_staging.games g WHERE json_array_length(profile->'playerStats')<>(SELECT count(*) FROM football_staging.game_players p WHERE p.game_id=g.id) OR json_array_length(profile->'teamStats')<>(SELECT count(*) FROM football_staging.game_teams t WHERE t.game_id=g.id)",
        "profile_play_counts": "SELECT count(*) FROM football_staging.games g JOIN nflverse_meta.play_coverage p ON p.game_id=g.id WHERE json_array_length(g.profile->'plays')<>p.served_plays",
        "metric_caps": "SELECT count(*) FROM football_staging.game_players WHERE json_array_length(metrics)>200",
        "unknown_rating_fantasy": "SELECT count(*) FROM football_analytics.players WHERE (payload->>'rating') IS NOT NULL OR (payload->>'fantasyPoints') IS NOT NULL",
        "unknown_stats_not_zero": "SELECT count(*) FROM football_analytics.players p WHERE NOT EXISTS (SELECT 1 FROM football_analytics.player_metrics m WHERE m.player_id=p.id AND m.season=p.season AND m.season_type=2 AND m.key='passingYards') AND (p.payload->>'passingYards') IS NOT NULL",
        "scheduled_scores_unknown": "SELECT count(*) FROM football_staging.games WHERE NOT completed AND ((payload->>'homeScore') IS NOT NULL OR (payload->>'awayScore') IS NOT NULL)",
        "catalog_season_scope": "SELECT count(*) FROM football_analytics.players WHERE season NOT IN (SELECT season FROM football_analytics.season_catalog)",
        "core_license_boundary": "SELECT count(*) FROM nflverse_meta.serving_inputs WHERE license<>'CC-BY-4.0'",
        "regular_player_aggregate_reconciliation": "SELECT count(*) FROM (SELECT season,player_id,sum(value) AS total FROM football_analytics.player_metrics WHERE season_type=2 AND key='passingYards' GROUP BY ALL) m JOIN football_analytics.players p ON p.id=m.player_id AND p.season=m.season WHERE try_cast(p.payload->>'passingYards' AS DOUBLE) IS DISTINCT FROM m.total",
        "team_roster_cap": "SELECT count(*) FROM (SELECT season,team_id FROM football_analytics.team_players GROUP BY ALL HAVING count(*)>200)",
        "player_alias_orphans": "SELECT count(*) FROM football_analytics.player_aliases a WHERE NOT EXISTS(SELECT 1 FROM football_analytics.players p WHERE p.id=a.player_id)",
        "game_alias_orphans": "SELECT count(*) FROM football_analytics.game_aliases a WHERE NOT EXISTS(SELECT 1 FROM football_staging.games g WHERE g.id=a.game_id)",
        "enrichment_orphans": "SELECT count(*) FROM football_analytics.player_enrichment e LEFT JOIN football_analytics.players p ON p.id=e.player_id AND p.season=e.season WHERE p.id IS NULL",
        "enrichment_finite": "SELECT count(*) FROM football_analytics.player_enrichment e,json_each(e.metrics) j WHERE NOT coalesce(isfinite(try_cast(j.value->>'value' AS DOUBLE)),false)",
        "enrichment_metric_cap": "SELECT count(*) FROM football_analytics.player_enrichment WHERE json_array_length(metrics)>200",
        "enrichment_keys_unique": "SELECT count(*) FROM (SELECT player_id,season,j.value->>'category',j.value->>'key' FROM football_analytics.player_enrichment,json_each(metrics) j GROUP BY ALL HAVING count(*)>1)",
        "summary_metric_cap": "SELECT count(*) FROM football_analytics.players WHERE json_array_length(payload->'summaryMetrics')>10",
        "team_summary_metric_cap": "SELECT count(*) FROM football_analytics.team_players WHERE json_array_length(payload->'summaryMetrics')>10",
        "master_state_season_scope": "SELECT count(*) FROM nflverse_meta.biography_provenance b JOIN mapped_players p ON p.resolved_id=b.player_id AND p._asset_id=b.asset_id WHERE b.family='players' AND b.field IN('jersey','status','team_id') AND b.season<>p.last_season",
        "roster_identity_accounting": "SELECT count(*) FROM resolved_rosters r WHERE r.id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM football_analytics.players p WHERE p.id=r.id AND p.season=r.season)",
        "historical_game_coverage": "SELECT count(*) FROM football_analytics.season_catalog s JOIN football_staging.coverage c USING(season) WHERE NOT s.has_schedule AND (c.status<>'unavailable' OR c.expected_games IS NOT NULL OR c.imported_games<>0)",
        "team_payload_identity": "SELECT count(*) FROM football_analytics.team_players WHERE (payload->>'team') IS DISTINCT FROM team_id OR (payload->>'id') IS DISTINCT FROM player_id",
        "snap_appearance_positive": "SELECT count(*) FROM nflverse_meta.game_player_inputs i JOIN matched_snaps s ON s.game_id=i.game_id AND s.player_id=i.player_id AND s.team_id=i.team_id WHERE i.source_kind='snap_counts' AND coalesce(s.offense_snaps,0)=0 AND coalesce(s.defense_snaps,0)=0 AND coalesce(s.st_snaps,0)=0",
        "wins_losses_ties": "SELECT count(*) FROM football_analytics.team_metrics WHERE games<>wins+losses+ties",
        "team_points_balance": "SELECT count(*) FROM (SELECT season,season_type FROM football_analytics.team_metrics GROUP BY ALL HAVING sum(points_for)<>sum(points_against))",
    }
    for field in enrichment.STATS:
        queries["team_stat_reconciliation:"+field] = (f"SELECT count(*) FROM football_analytics.team_players p LEFT JOIN team_player_stats s USING(season,team_id,player_id) "
            f"WHERE try_cast(p.payload->>{q(field)} AS DOUBLE) IS DISTINCT FROM s.{ident(field)}")
    # A profile can contain hundreds of play descriptions. Multiple JSON path
    # extractions over 28 seasons can exceed even a 4GB cap. Filter a physical
    # season column before parsing JSON, so validation has bounded working memory.
    profile_checks = {"profile_caps", "profile_embedded_game", "profile_stat_counts", "profile_play_counts"}
    seasons = [row[0] for row in db.execute("SELECT DISTINCT season FROM football_staging.games ORDER BY season").fetchall()]
    for label, sql in queries.items():
        if label in profile_checks:
            for season in seasons:
                db.execute(f"CREATE OR REPLACE TEMP VIEW validation_games AS SELECT * FROM football_staging.games WHERE season={int(season)}")
                check(db, f"{label}:{season}", sql.replace("football_staging.games", "validation_games"), results)
        else:
            check(db, label, sql, results)
    # Stream full GameProfile payloads, one game at a time. No all-games JSON in RAM.
    expected = {"game", "teams", "playerStats", "teamStats", "plays", "sources"}
    player_fields = {"id", "name", "position", "team", "jersey", "height", "weight", "college", "headshot", "status", "season", *NULL_STATS}
    count = 0
    cur = db.execute("SELECT profile FROM football_staging.games ORDER BY season,id")
    while row := cur.fetchone():
        profile = json.loads(row[0])
        assert set(profile) == expected
        assert re.fullmatch(r"[0-9]{4}_[0-9]{2}_[A-Z]{2,3}_[A-Z]{2,3}", profile["game"]["id"])
        assert len({p["id"] for p in profile["plays"]}) == len(profile["plays"])
        for item in profile["playerStats"]:
            assert set(item["player"]) == player_fields
            assert item["player"]["team"] in {t["id"] for t in profile["teams"]}
            assert len({(m["category"],m["key"]) for m in item["metrics"]}) == len(item["metrics"])
            for m in item["metrics"]:
                assert set(m) == {"category", "key", "label", "value", "displayValue"}
        for source in profile["sources"]:
            assert source["license"].startswith("CC-BY-4.0") and source["rows"] >= 0
        count += 1
    results["streamed_valid_gameprofiles"] = count


def publish(args):
    try:
        import duckdb
    except ImportError:
        raise SystemExit("duckdb absent. Install scripts/requirements-nflverse.txt first.")
    if duckdb.__version__ != "1.5.6":
        raise SystemExit(f"Expected duckdb 1.5.6; found {duckdb.__version__}")
    raw_root = args.raw.resolve()
    out = args.output.resolve()
    if not out.is_relative_to(ROOT / "data") or out == raw_root or raw_root.is_relative_to(out):
        raise SystemExit("Output must be a separate local directory beneath workspace data/")
    out.mkdir(parents=True, exist_ok=True, mode=0o700)
    raw_lock = (raw_root / ".lock").open("a")
    fcntl.flock(raw_lock, fcntl.LOCK_SH | fcntl.LOCK_NB)
    with (out / ".model.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        manifest_path = raw_root / "manifest.json"
        manifest_hash = sha(manifest_path)
        manifest = json.loads(manifest_path.read_text())
        records = manifest["records"]
        if len({r["id"] for r in records}) != len(records) or any(r["status"] != "complete" for r in records):
            raise ValueError("Manifest must contain unique completed assets only")
        if len(records) != manifest["planned_assets"] or sum(r["rows"] for r in records) != manifest["rows"]:
            raise ValueError("Manifest totals do not reconcile")
        hashes = {"manifest": manifest_hash, "script": sha(__file__), "enrichment": sha(ROOT / "scripts/nflverse_enrichment.py"), "sql_contract": sha(ROOT / "src/lib/football/sql.ts"),
                  "types_contract": sha(ROOT / "src/lib/nfl-types.ts"), "store_contract": sha(ROOT / "src/lib/nfl-store.ts"),
                  "history_contract": sha(ROOT / "src/lib/football/history.ts")}
        run_id = hashlib.sha256(json.dumps(hashes, sort_keys=True).encode()).hexdigest()[:24]
        final = out / "publications" / run_id
        final.parent.mkdir(exist_ok=True, mode=0o700)
        if final.exists():
            receipt = json.loads((final / "validation.json").read_text())
            if sha(final / "my_db.duckdb") != receipt["database_sha256"]:
                raise ValueError("Existing immutable publication checksum mismatch")
            log(f"Verified existing publication: {final}")
        else:
            work = out / (".building-" + uuid.uuid4().hex)
            work.mkdir(mode=0o700)
            db = None
            try:
                log(f"publication {run_id}: {len(records)} assets, {manifest['rows']:,} raw rows")
                db = duckdb.connect(":memory:", config={"allow_unsigned_extensions": "false", "autoinstall_known_extensions": "false",
                    "autoload_known_extensions": "false", "memory_limit": args.memory_limit, "threads": str(args.threads)})
                db.execute(f"SET temp_directory={q(work / 'spill')}; SET preserve_insertion_order=false; SET TimeZone='UTC'")
                db.execute(f"ATTACH {q(work / 'my_db.duckdb')} AS my_db; USE my_db")
                results = {}
                land_raw(db, records, raw_root, results)
                seasons = build_serving(db, records, run_id, results)
                log("validating serving contract, joins, limits and every GameProfile")
                validate(db, results)
                inventory = dict_rows(db, "SELECT schema_name,table_name,estimated_size AS rows FROM duckdb_tables() "
                                      "WHERE database_name='my_db' ORDER BY schema_name,table_name")
                for item in inventory:
                    item["rows"] = db.execute(f"SELECT count(*) FROM {ident(item['schema_name'])}.{ident(item['table_name'])}").fetchone()[0]
                receipt = {"status": "passed", "publication": run_id, "created_at": dt.datetime.now(dt.timezone.utc).isoformat(),
                           "duckdb_version": duckdb.__version__, "input_hashes": hashes, "assets": len(records),
                           "parquet_files": sum(len(r["outputs"]) for r in records), "raw_rows": manifest["rows"],
                           "raw_format_version": RAW_FORMAT_VERSION, "raw_table_fingerprints": raw_table_fingerprints(records),
                           "serving_seasons": seasons, "checks": results, "tables": inventory,
                           "source_retrieved_at": max(r["retrievals"][0]["retrieved_at"] for r in records),
                           "coverage": dict_rows(db, "SELECT * EXCLUDE(updated_at) FROM football_staging.coverage ORDER BY season,season_type"),
                           "exclusions": dict_rows(db, "SELECT kind,reason,sum(rows) AS rows FROM nflverse_meta.exclusions GROUP BY ALL ORDER BY 1,2"),
                           "data_coverage": dict_rows(db, "SELECT * FROM nflverse_meta.publication_counts ORDER BY metric"),
                           "biography_coverage": dict_rows(db, "SELECT * FROM nflverse_meta.coverage_audit ORDER BY season"),
                           "source_usage": dict_rows(db, "SELECT * FROM nflverse_meta.source_usage ORDER BY repository,family,variant"),
                           "validation_warnings": dict_rows(db, "SELECT code,count(*) AS rows FROM football_staging.validations GROUP BY code ORDER BY code"),
                           "season_counts": dict_rows(db, "SELECT g.season,count(*) AS games,count(*) FILTER(WHERE completed) AS completed,"
                             "count(*) FILTER(WHERE has_boxscore) AS boxes,count(*) FILTER(WHERE has_plays) AS plays,"
                             "(SELECT count(*) FROM football_analytics.players p WHERE p.season=g.season) AS players "
                             "FROM football_staging.games g GROUP BY g.season ORDER BY g.season")}
                db.execute("CREATE TABLE nflverse_meta.publications(publication VARCHAR, manifest_sha256 VARCHAR, validation JSON)")
                db.execute("INSERT INTO nflverse_meta.publications VALUES (?,?,?)", [run_id, manifest_hash, json.dumps(receipt)])
                db.execute("CHECKPOINT")
                db.close()
                db = None
                current_hashes = {"manifest": sha(manifest_path), "script": sha(__file__), "enrichment": sha(ROOT / "scripts/nflverse_enrichment.py"),
                    "sql_contract": sha(ROOT / "src/lib/football/sql.ts"), "types_contract": sha(ROOT / "src/lib/nfl-types.ts"),
                    "store_contract": sha(ROOT / "src/lib/nfl-store.ts"), "history_contract": sha(ROOT / "src/lib/football/history.ts")}
                if current_hashes != hashes:
                    raise ValueError("Manifest/script/app contract changed during build; publication refused")
                receipt["database_sha256"] = sha(work / "my_db.duckdb")
                receipt["database_bytes"] = (work / "my_db.duckdb").stat().st_size
                (work / "validation.json").write_text(json.dumps(receipt, indent=2) + "\n")
                table_lines = ["# Local publication tables", "", "Raw and metadata are PRIVATE. Only core CC-BY-derived serving tables are app-facing.", "", "| Schema | Table | Rows |", "|---|---|---:|"]
                table_lines += [f"| {x['schema_name']} | {x['table_name']} | {x['rows']} |" for x in inventory]
                table_lines += ["| nflverse_meta | publications | 1 |"]
                (work / "TABLES.md").write_text("\n".join(table_lines) + "\n")
                (work / "HANDOFF.md").write_text(
                    f"# Local serving publication {run_id}\n\nDatabase: `{final / 'my_db.duckdb'}`\n\n"
                    "Validated immutable local snapshot; no remote writes. Attach the file as `my_db` for exact app SQL. "
                    "See validation.json for all counts, exclusions and checks; TABLES.md lists upload tables.\n\n"
                    "## Boundaries\n\n"
                    "- Keep nflverse_raw, nflverse_meta and football_raw PRIVATE. All 1:1 manifest assets/variants, licenses, retrieval receipts and file hashes retained. "
                    "CC-BY-SA FTN/participation and fantasy rights-unverified sources NEVER feed serving.\n"
                    "- Public serving derives only from selected nflverse-data schedules, teams, players, rosters, stats_player WEEK, stats_team WEEK and PBP (CC-BY-4.0). "
                    "Retain attribution and image/trademark rights caveats.\n"
                    "- Player IDs prefer native GSIS, then safely crosswalked PFR/ESPN; roster- IDs are local deterministic identities from exact name+DOB or scoped source rows. Games use native NFLverse game IDs. "
                    "ESPN crosswalks remain metadata only, so missing/colliding ESPN IDs do not remove historical games or players.\n"
                    "- Team IDs use a verified ESPN crosswalk, NOT the raw NFL/GSIS team_id. Historical relocations share franchise IDs. "
                    "Historical roster-only teams use historical- source-abbreviation IDs, without asserted modern-franchise continuity. Names/colors/divisions are source snapshots.\n"
                    "- Observed roster seasons also serve through season_catalog. Pre-schedule seasons have unavailable game coverage and unknown game totals; no schedule is fabricated.\n"
                    "- Profile plays are chronological, at most 1000; any truncation is audited. Scores come from schedules; PBP disagreement is audited. "
                    "Missing metrics stay null, never synthetic zero. Player categories without activity are absent; within active categories observed zero components remain zero.\n"
                    "- Missing PRE/unpublished POST coverage has expected_games=NULL and status=unavailable. "
                    "Complete describes published schedule/box/play presence, not all athletes mapped or official season completion.\n"
                    "- App DDL and MODELS run directly from src/lib/football/sql.ts. No official season_player_stats rows are populated because "
                    "weekly statistics are the single aggregate input; overlapping season-summary variants remain raw-only.\n"
                    "- Empty writer/checkpoint control tables are not ingestion cursors for ESPN. Do not mix the ESPN writer into these snapshots without source-aware ownership.\n"
                    "- Raw variants remain separate: never sum all raw tables or weekly plus season/reg/post/all-years releases.\n\n"
                    "## Repeat / append publication\n\n"
                    "Run the same command after a completed manifest update. A fresh immutable snapshot is built and CURRENT.json is atomically replaced; "
                    "old publications remain intact. Failure leaves the pointer unchanged. Repeated identical inputs verify the existing DB checksum. "
                    "No network access, package installation, MotherDuck connection, app edits or uploads occur in the model script.\n")
                spill = work / "spill"
                if spill.exists():
                    shutil.rmtree(spill)
                for path in work.iterdir():
                    if path.is_file():
                        os.chmod(path, 0o600)
                        with path.open("rb") as f:
                            os.fsync(f.fileno())
                os.replace(work, final)
            except BaseException:
                if db is not None:
                    db.close()
                # Keep diagnostics/private partial DB for investigation; NEVER publish.
                (work / "FAILED.txt").write_text("Publication failed; CURRENT.json was not changed.\n")
                raise
        pointer = out / (".CURRENT-" + uuid.uuid4().hex + ".json")
        pointer.write_text(json.dumps({"publication": run_id, "database": str(final / "my_db.duckdb"),
                                      "validation": str(final / "validation.json"), "database_sha256": receipt["database_sha256"]}, indent=2) + "\n")
        os.chmod(pointer, 0o600)
        with pointer.open("rb") as f:
            os.fsync(f.fileno())
        os.replace(pointer, out / "CURRENT.json")
        fd = os.open(out, os.O_RDONLY)
        try:
            os.fsync(fd)
        finally:
            os.close(fd)
        log(f"PASS: {final / 'my_db.duckdb'}")
        log(f"Validation: {final / 'validation.json'}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--raw", type=Path, default=ROOT / "data/nflverse-backfill")
    parser.add_argument("--output", type=Path, default=ROOT / "data/nflverse-serving")
    parser.add_argument("--memory-limit", default="4GB")
    parser.add_argument("--threads", type=int, default=2)
    args = parser.parse_args()
    if not 1 <= args.threads <= 16:
        parser.error("threads must be 1..16")
    publish(args)


if __name__ == "__main__":
    main()
