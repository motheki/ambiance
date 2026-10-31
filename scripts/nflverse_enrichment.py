"""Source-aware NFLverse identity, biography, historical roster and metric models.

No network I/O. All inputs are previously ingested public NFLverse release assets.
This module never uses fuzzy/name-only identity matches or sums source rates.
"""
from __future__ import annotations

import re

EXTRA_VIEWS = {
    "weekly_rosters": "weekly_rosters__roster_weekly_year",
    "pfr_rosters": "misc__pfr_rosters",
    "draft_picks": "draft_picks__draft_picks",
    "combine": "combine__combine",
    "snap_counts": "snap_counts__snap_counts_year",
    "ngs_passing": "nextgen_stats__ngs_passing",
    "ngs_receiving": "nextgen_stats__ngs_receiving",
    "ngs_rushing": "nextgen_stats__ngs_rushing",
    "pfr_passing": "pfr_advstats__advstats_season_pass",
    "pfr_receiving": "pfr_advstats__advstats_season_rec",
    "pfr_rushing": "pfr_advstats__advstats_season_rush",
    "pfr_defensive": "pfr_advstats__advstats_season_def",
}
BIO_FIELDS = ["name", "position", "team_id", "jersey", "height_inches", "weight", "college", "headshot", "status"]
STATS = {"passingYards": "passingYards", "passingTds": "passingTouchdowns", "interceptions": "interceptions",
         "rushingYards": "rushingYards", "rushingTds": "rushingTouchdowns", "receivingYards": "receivingYards",
         "receivingTds": "receivingTouchdowns", "receptions": "receptions", "targets": "receivingTargets"}


def quote(value):
    return "'" + str(value).replace("'", "''") + "'"


def identifier(value):
    return '"' + value.replace('"', '""') + '"'


def height_sql(column):
    return (f"CASE WHEN {column} BETWEEN 48 AND 96 THEN floor({column}/12)::INTEGER::VARCHAR||chr(39)||' '||"
            f"printf('%g',round(({column}%12)::DOUBLE,2))||chr(34) END")


def master_season_sql(value):
    """Jersey/status/team are observed season state, not timeless biography."""
    return f"CASE WHEN s.season=p.last_season THEN {value} END"


def prepare(db):
    for name, table in EXTRA_VIEWS.items():
        db.execute(f"CREATE TEMP VIEW {name} AS SELECT * FROM nflverse_raw.nflverse_data__{table}")
        if db.execute("SELECT count(*) FROM nflverse_meta.assets WHERE variant=? AND (license->>'id')<>'CC-BY-4.0'",
                      ["nflverse_data__" + table]).fetchone()[0]:
            raise ValueError(f"Supplemental serving license changed: {name}")
    db.execute("CREATE TEMP MACRO clean(v) AS nullif(trim(v::VARCHAR),'')")
    db.execute("CREATE TEMP MACRO pname(v) AS lower(trim(regexp_replace(v::VARCHAR,'[[:space:]]+',' ','g')))")
    db.execute("CREATE TEMP MACRO pfrid(v) AS CASE WHEN regexp_full_match(v::VARCHAR,'[A-Za-z0-9]{1,20}') THEN v::VARCHAR END")
    db.execute("CREATE TEMP TABLE identity_rows AS SELECT gsis_id,espn_id,pfr_id,display_name AS name,try_cast(birth_date AS DATE) birth_date FROM players "
               "UNION SELECT gsis_id,espn_id,pfr_id,full_name,birth_date FROM rosters "
               "UNION SELECT gsis_id,espn_id,pfr_id,full_name,birth_date FROM weekly_rosters "
               "UNION SELECT gsis_id,NULL,pfr_player_id,pfr_player_name,NULL FROM draft_picks "
               "UNION SELECT NULL,NULL,pfr_player_id,player,try_cast(birth_date AS DATE) FROM pfr_rosters")
    db.execute("CREATE TEMP TABLE direct_alias_candidates AS SELECT DISTINCT playerid(gsis_id) player_id,unnest(["
               "CASE WHEN espn(espn_id) IS NOT NULL THEN 'espn-'||espn(espn_id) END,"
               "CASE WHEN pfrid(pfr_id) IS NOT NULL THEN 'pfr-'||pfrid(pfr_id) END]) alias_id "
               "FROM identity_rows WHERE playerid(gsis_id) IS NOT NULL")
    db.execute("CREATE TABLE nflverse_meta.identity_alias_conflicts AS SELECT alias_id,list(DISTINCT player_id ORDER BY player_id) candidate_ids "
               "FROM direct_alias_candidates WHERE alias_id IS NOT NULL GROUP BY alias_id HAVING count(DISTINCT player_id)>1")
    db.execute("CREATE TEMP TABLE unique_direct_aliases AS SELECT alias_id,min(player_id) player_id FROM direct_alias_candidates "
               "WHERE alias_id IS NOT NULL GROUP BY alias_id HAVING count(DISTINCT player_id)=1")
    db.execute("CREATE TEMP MACRO canonical(g,e,p) AS coalesce(playerid(g),"
               "(SELECT player_id FROM unique_direct_aliases WHERE alias_id='pfr-'||pfrid(p)),"
               "(SELECT player_id FROM unique_direct_aliases WHERE alias_id='espn-'||espn(e)),"
               "CASE WHEN pfrid(p) IS NOT NULL AND NOT EXISTS(SELECT 1 FROM nflverse_meta.identity_alias_conflicts WHERE alias_id='pfr-'||pfrid(p)) THEN 'pfr-'||pfrid(p) END,"
               "CASE WHEN espn(e) IS NOT NULL AND NOT EXISTS(SELECT 1 FROM nflverse_meta.identity_alias_conflicts WHERE alias_id='espn-'||espn(e)) THEN 'espn-'||espn(e) END)")
    db.execute("CREATE TEMP TABLE name_birth_candidates AS SELECT DISTINCT pname(name) name_key,birth_date,canonical(gsis_id,espn_id,pfr_id) player_id "
               "FROM identity_rows WHERE clean(name) IS NOT NULL AND birth_date IS NOT NULL AND canonical(gsis_id,espn_id,pfr_id) IS NOT NULL")
    db.execute("CREATE TEMP TABLE unique_name_birth AS SELECT name_key,birth_date,min(player_id) player_id FROM name_birth_candidates "
               "GROUP BY name_key,birth_date HAVING count(DISTINCT player_id)=1")
    db.execute("CREATE TABLE nflverse_meta.name_birth_conflicts AS SELECT name_key,birth_date,count(DISTINCT player_id) candidate_count "
               "FROM name_birth_candidates GROUP BY name_key,birth_date HAVING count(DISTINCT player_id)>1")
    db.execute("CREATE TEMP MACRO rosterid(g,e,p,n,b,s,t) AS coalesce(canonical(g,e,p),"
               "(SELECT player_id FROM unique_name_birth WHERE name_key=pname(n) AND birth_date=try_cast(b AS DATE)),"
               "CASE WHEN clean(n) IS NOT NULL THEN 'roster-'||substr(sha256(CASE WHEN b IS NOT NULL THEN pname(n)||'|'||b::VARCHAR "
               "ELSE 'row|'||s::VARCHAR||'|'||coalesce(t,'unknown')||'|'||pname(n) END),1,20) END)")
    db.execute("CREATE TEMP MACRO rosterteam(t,s) AS CASE WHEN clean(t) IS NULL OR t IN ('FA','UNK','N/A') THEN NULL "
               "WHEN s IN (SELECT DISTINCT season FROM games) THEN teamid(t) "
               "WHEN regexp_full_match(t,'[A-Z0-9-]{1,8}') THEN 'historical-'||t END")
    db.execute("CREATE TEMP TABLE all_rosters AS SELECT *,0 AS priority,'weekly_rosters' AS family FROM weekly_rosters "
               "UNION ALL BY NAME SELECT *,1 AS priority,'rosters' AS family FROM rosters")
    db.execute("CREATE TEMP TABLE resolved_rosters AS SELECT *,rosterid(gsis_id,espn_id,pfr_id,full_name,birth_date,season,team) id,"
               "rosterteam(team,season) team_id,CASE WHEN canonical(gsis_id,espn_id,pfr_id) IS NOT NULL THEN 'external_id' "
               "WHEN EXISTS(SELECT 1 FROM unique_name_birth b WHERE b.name_key=pname(full_name) AND b.birth_date=all_rosters.birth_date) THEN 'unique_exact_name_birth_date' "
               "WHEN birth_date IS NOT NULL THEN 'local_name_birth_date' ELSE 'local_season_team_name' END identity_method FROM all_rosters")
    db.execute("CREATE TABLE nflverse_meta.roster_identity_audit AS SELECT DISTINCT season,id,identity_method,"
               "gsis_id,espn_id,pfr_id,full_name,birth_date,team,_asset_id FROM resolved_rosters")
    db.execute("CREATE TEMP TABLE alias_candidates AS SELECT DISTINCT canonical(gsis_id,espn_id,pfr_id) player_id,"
               "unnest([playerid(gsis_id),CASE WHEN espn(espn_id) IS NOT NULL THEN 'espn-'||espn(espn_id) END,espn(espn_id),"
               "CASE WHEN pfrid(pfr_id) IS NOT NULL THEN 'pfr-'||pfrid(pfr_id) END]) alias_id FROM identity_rows "
               "UNION SELECT DISTINCT id,unnest([playerid(gsis_id),CASE WHEN espn(espn_id) IS NOT NULL THEN 'espn-'||espn(espn_id) END,espn(espn_id),"
               "CASE WHEN pfrid(pfr_id) IS NOT NULL THEN 'pfr-'||pfrid(pfr_id) END]) FROM resolved_rosters")

    for view, expression in [("players","canonical(gsis_id,espn_id,pfr_id)"),("draft_picks","canonical(gsis_id,NULL,pfr_player_id)"),
                             ("combine","canonical(NULL,NULL,pfr_id)"),("pfr_rosters","canonical(NULL,NULL,pfr_player_id)")]:
        db.execute(f"CREATE TEMP TABLE mapped_{view} AS SELECT *,{expression} resolved_id FROM {view}")


def build_players(db, player_json):
    # Unknown historical abbreviations stay source identifiers. We do not assert
    # that a reused 1920 team code is the modern NFL franchise of the same name.
    db.execute("INSERT INTO football_staging.teams SELECT DISTINCT r.team_id,r.season,"
               "json_object('id',r.team_id,'name',r.team||' (historical roster)','abbreviation',r.team,"
               "'conference',NULL,'division',NULL,'logo',NULL,'color',NULL,'alternateColor',NULL) "
               "FROM resolved_rosters r WHERE starts_with(r.team_id,'historical-')")
    db.execute("CREATE TEMP TABLE biography_candidates(id VARCHAR,season INTEGER,team_id VARCHAR,name VARCHAR,position VARCHAR,jersey INTEGER,"
               "height_inches DOUBLE,weight INTEGER,college VARCHAR,headshot VARCHAR,status VARCHAR,week INTEGER,priority INTEGER,family VARCHAR,asset_id VARCHAR)")
    db.execute("INSERT INTO biography_candidates SELECT id,season,team_id,clean(full_name),clean(position),try_cast(jersey_number AS INTEGER),"
               "CASE WHEN height BETWEEN 48 AND 96 THEN height END,CASE WHEN weight>0 THEN weight END,clean(college),clean(headshot_url),clean(status),"
               "coalesce(week,0),priority,family,_asset_id FROM resolved_rosters WHERE id IS NOT NULL")
    # Preserve actual statistical participants even when no roster observation exists.
    db.execute("INSERT INTO biography_candidates SELECT id,season,team_id,coalesce(clean(player_display_name),clean(player_name)),clean(position),NULL,"
               "NULL,NULL,NULL,clean(headshot_url),NULL,week,2,'stats_player',_asset_id FROM latest_player_game WHERE id IS NOT NULL")
    db.execute("CREATE TEMP TABLE observed_player_seasons AS SELECT DISTINCT id,season FROM biography_candidates "
               "UNION SELECT resolved_id,last_season FROM mapped_players WHERE last_season BETWEEN 1920 AND 2100")
    db.execute("INSERT INTO biography_candidates SELECT p.resolved_id,s.season,"
               "CASE WHEN s.season=p.last_season THEN rosterteam(p.latest_team,s.season) END,clean(p.display_name),clean(p.position),"+master_season_sql("try_cast(p.jersey_number AS INTEGER)")+","
               "CASE WHEN p.height BETWEEN 48 AND 96 THEN p.height END,CASE WHEN p.weight>0 THEN p.weight END,clean(p.college_name),clean(p.headshot),"+master_season_sql("clean(p.status)")+","
               "0,3,'players',p._asset_id FROM mapped_players p JOIN observed_player_seasons s ON s.id=p.resolved_id")
    db.execute("INSERT INTO biography_candidates SELECT r.resolved_id,r.season,rosterteam(r.nfl,r.season),clean(r.player),clean(r.pos),r.no,"
               "try_cast(split_part(r.ht,'-',1) AS DOUBLE)*12+try_cast(split_part(r.ht,'-',2) AS DOUBLE),try_cast(r.wt AS INTEGER),clean(r.college_univ),NULL,NULL,"
               "0,4,'misc',r._asset_id FROM mapped_pfr_rosters r WHERE r.resolved_id IS NOT NULL")
    db.execute("INSERT INTO biography_candidates SELECT s.id,s.season,NULL,NULL,clean(c.pos),NULL,"
               "try_cast(split_part(c.ht,'-',1) AS DOUBLE)*12+try_cast(split_part(c.ht,'-',2) AS DOUBLE),try_cast(c.wt AS INTEGER),clean(c.school),NULL,NULL,"
               "0,5,'combine',c._asset_id FROM mapped_combine c JOIN observed_player_seasons s ON s.id=c.resolved_id")
    db.execute("INSERT INTO biography_candidates SELECT s.id,s.season,NULL,NULL,clean(d.position),NULL,NULL,NULL,clean(d.college),NULL,NULL,"
               "0,6,'draft_picks',d._asset_id FROM mapped_draft_picks d JOIN observed_player_seasons s ON s.id=d.resolved_id")
    # Field-level fallback: a NULL in a preferred row must not hide a known value
    # in a lower-priority source. Rates/statistics are handled separately below.
    expressions = [f"first({field} ORDER BY priority,week DESC,asset_id,team_id) FILTER(WHERE {field} IS NOT NULL) AS {field}" for field in BIO_FIELDS]
    db.execute("CREATE TEMP TABLE player_candidates AS SELECT id,season," + ",".join(expressions) +
               " FROM biography_candidates WHERE id IS NOT NULL GROUP BY id,season")
    db.execute("ALTER TABLE player_candidates ADD COLUMN height VARCHAR")
    db.execute("UPDATE player_candidates SET height=" + height_sql("height_inches"))
    db.execute("INSERT INTO football_staging.players SELECT id,season,team_id," + player_json() + ",'nflverse_reconciled',current_timestamp FROM player_candidates")
    db.execute("CREATE TABLE nflverse_meta.biography_provenance(season INTEGER,player_id VARCHAR,field VARCHAR,family VARCHAR,asset_id VARCHAR)")
    for field in BIO_FIELDS:
        db.execute(f"INSERT INTO nflverse_meta.biography_provenance SELECT season,id,{quote(field)},"
                   f"first(family ORDER BY priority,week DESC,asset_id,team_id),first(asset_id ORDER BY priority,week DESC,asset_id,team_id) "
                   f"FROM biography_candidates WHERE {field} IS NOT NULL GROUP BY season,id")
    db.execute("INSERT INTO nflverse_meta.exclusions SELECT 'roster',season,coalesce(full_name,'NULL'),'missing_name_and_external_identity',count(*) "
               "FROM resolved_rosters WHERE id IS NULL GROUP BY ALL")


def add_snaps(db):
    db.execute("CREATE TEMP TABLE matched_snaps AS SELECT s.*,canonical(NULL,NULL,pfr_player_id) player_id,teamid(team) team_id "
               "FROM snap_counts s WHERE game_type IN ('REG','POST','WC','DIV','CON','SB')")
    duplicate = db.execute("SELECT count(*) FROM (SELECT game_id,player_id,team_id FROM matched_snaps WHERE player_id IS NOT NULL GROUP BY ALL HAVING count(*)>1)").fetchone()[0]
    if duplicate:
        raise ValueError(f"Ambiguous snap-count grain: {duplicate}")
    db.execute("CREATE TEMP TABLE snap_metrics AS SELECT s.game_id,s.season,stype(s.game_type) season_type,s.player_id,s.team_id,s._asset_id,"
               "to_json(list_filter([CASE WHEN offense_snaps IS NOT NULL THEN json_object('category','snaps','key','offenseSnaps','label','Offensive snaps','value',offense_snaps,'displayValue',offense_snaps::BIGINT::VARCHAR) END,"
               "CASE WHEN defense_snaps IS NOT NULL THEN json_object('category','snaps','key','defenseSnaps','label','Defensive snaps','value',defense_snaps,'displayValue',defense_snaps::BIGINT::VARCHAR) END,"
               "CASE WHEN st_snaps IS NOT NULL THEN json_object('category','snaps','key','specialTeamsSnaps','label','Special teams snaps','value',st_snaps,'displayValue',st_snaps::BIGINT::VARCHAR) END],x->x IS NOT NULL)) metrics "
               "FROM matched_snaps s JOIN games g ON g.id=s.game_id JOIN football_staging.players p ON p.id=s.player_id AND p.season=s.season "
               "WHERE s.team_id IN (g.home_id,g.away_id) AND (coalesce(offense_snaps,0)>0 OR coalesce(defense_snaps,0)>0 OR coalesce(st_snaps,0)>0)")
    db.execute("CREATE TABLE nflverse_meta.game_player_inputs AS SELECT game_id,player_id,team_id,'weekly_stats' source_kind FROM football_staging.game_players")
    db.execute("INSERT INTO nflverse_meta.game_player_inputs SELECT s.game_id,s.player_id,s.team_id,'snap_counts' FROM snap_metrics s "
               "WHERE NOT EXISTS(SELECT 1 FROM football_staging.game_players p WHERE p.game_id=s.game_id AND p.player_id=s.player_id AND p.team_id=s.team_id)")
    db.execute("UPDATE football_staging.game_players p SET metrics=to_json(list_concat(p.metrics::JSON[],s.metrics::JSON[])) "
               "FROM snap_metrics s WHERE p.game_id=s.game_id AND p.player_id=s.player_id AND p.team_id=s.team_id")
    db.execute("INSERT INTO football_staging.game_players SELECT s.game_id,s.season,s.season_type,s.player_id,s.team_id,"
               "json_merge_patch(p.payload,json_object('team',s.team_id)),s.metrics FROM snap_metrics s "
               "JOIN football_staging.players p ON p.id=s.player_id AND p.season=s.season "
               "WHERE NOT EXISTS(SELECT 1 FROM football_staging.game_players g WHERE g.game_id=s.game_id AND g.player_id=s.player_id AND g.team_id=s.team_id)")


def add_metric_rows(db, view, category, columns, *, identity, season="season", where="TRUE", priority="0"):
    """Copy scalar source observations; select one whole season record upstream.

    No mean/sum of published rates or overlap between season and weekly variants.
    """
    fields = {r[0] for r in db.execute(f"DESCRIBE {view}").fetchall()}
    for column, label in columns.items():
        if column not in fields:
            continue
        key = column if category in {"draft", "combine"} else category + "_" + column
        multiplier = 100 if (category,column) in {("ngs_rushing","rush_pct_over_expected"),("pfr_receiving","drop_percent"),("pfr_defensive","cmp_percent"),("pfr_defensive","m_tkl_percent")} else 1
        db.execute("INSERT INTO nflverse_meta.metric_definitions VALUES (?,?,?,?,?,?)", [category,key,label,column,"fraction × 100" if multiplier==100 else "source units", "published REG season observation; never summed"])
        db.execute(f"INSERT INTO enrichment_observations SELECT {identity},{season},{quote(category)},{quote(key)},"
                   f"{quote(label)},try_cast({identifier(column)} AS DOUBLE)*{multiplier},_asset_id,{priority} FROM {view} "
                   f"WHERE ({where}) AND {identifier(column)} IS NOT NULL AND {identity} IS NOT NULL")


NGS = {
    "passing": {"avg_time_to_throw":"NGS · Time to throw (seconds)","avg_completed_air_yards":"NGS · Completed air yards per pass", "avg_intended_air_yards":"NGS · Intended air yards per pass",
                "aggressiveness":"NGS · Aggressive throw percentage", "completion_percentage_above_expectation":"NGS · Completion percentage above expectation", "expected_completion_percentage":"NGS · Expected completion percentage", "max_air_distance":"NGS · Longest pass air distance (yards)", "max_completed_air_distance":"NGS · Longest completed pass air distance (yards)"},
    "receiving": {"avg_cushion":"NGS · Cushion (yards)", "avg_separation":"NGS · Separation (yards)","avg_yac":"NGS · Yards after catch per reception", "avg_expected_yac":"NGS · Expected YAC per reception", "avg_yac_above_expectation":"NGS · YAC above expectation per reception", "catch_percentage":"NGS · Catch percentage"},
    "rushing": {"efficiency":"NGS · Rushing efficiency", "percent_attempts_gte_eight_defenders":"NGS · Rushes facing eight defenders (%)", "avg_time_to_los":"NGS · Time to line of scrimmage (seconds)", "expected_rush_yards":"NGS · Expected rushing yards", "rush_yards_over_expected":"NGS · Rushing yards above expectation", "rush_yards_over_expected_per_att":"NGS · Rushing yards above expectation per attempt", "rush_pct_over_expected":"NGS · Rushes above expectation (%)"},
}
PFR = {
    "passing": {"pocket_time":"PFR · Pocket time (seconds)","pressure_pct":"PFR · Pressure percentage", "bad_throw_pct":"PFR · Bad throw percentage", "on_tgt_pct":"PFR · On-target percentage", "drops":"PFR · Dropped passes", "times_pressured":"PFR · Pressures faced", "times_blitzed":"PFR · Blitzes faced", "pa_pass_yards":"PFR · Play-action passing yards", "rpo_yards":"PFR · RPO yards"},
    "rushing": {"ybc":"PFR · Rushing yards before contact", "ybc_att":"PFR · Yards before contact per attempt", "yac":"PFR · Rushing yards after contact", "yac_att":"PFR · Yards after contact per attempt", "brk_tkl":"PFR · Broken tackles"},
    "receiving": {"adot":"PFR · Average depth of target (yards)", "ybc":"PFR · Receiving yards before catch", "yac":"PFR · Receiving yards after catch", "drop":"PFR · Dropped targets", "drop_percent":"PFR · Drop percentage", "brk_tkl":"PFR · Broken tackles after catch"},
    "defensive": {"tgt":"PFR · Targets in coverage", "cmp_percent":"PFR · Completion percentage allowed", "yds":"PFR · Coverage yards allowed", "rat":"PFR · Passer rating allowed", "bltz":"PFR · Blitzes", "hrry":"PFR · Hurries", "prss":"PFR · Pressures", "m_tkl":"PFR · Missed tackles", "m_tkl_percent":"PFR · Missed tackle percentage"},
}


def enrich(db):
    db.execute("CREATE TEMP TABLE enrichment_observations(player_id VARCHAR,season INTEGER,category VARCHAR,key VARCHAR,label VARCHAR,value DOUBLE,asset_id VARCHAR,priority INTEGER)")
    db.execute("CREATE TABLE nflverse_meta.metric_definitions(category VARCHAR,key VARCHAR,label VARCHAR,source_column VARCHAR,unit_transform VARCHAR,aggregation VARCHAR)")
    db.execute("CREATE TABLE nflverse_meta.enrichment_ambiguities(family VARCHAR,season INTEGER,player_id VARCHAR,rows BIGINT,reason VARCHAR)")
    for kind, columns in NGS.items():
        view = "ngs_" + kind
        db.execute(f"CREATE TEMP VIEW selected_{view} AS SELECT * FROM {view} WHERE week=0 AND season_type='REG' "
                   "QUALIFY count(*) OVER(PARTITION BY season,player_gsis_id)=1")
        db.execute(f"INSERT INTO nflverse_meta.enrichment_ambiguities SELECT {quote(view)},season,player_gsis_id,count(*),'multiple season aggregate rows; rate not averaged' "
                   f"FROM {view} WHERE week=0 AND season_type='REG' GROUP BY season,player_gsis_id HAVING count(*)>1")
        add_metric_rows(db,"selected_"+view,view,columns,identity="playerid(player_gsis_id)")
    for kind, columns in PFR.items():
        view = "pfr_" + kind
        team_column = "team" if kind == "passing" else "tm"
        db.execute(f"CREATE TEMP VIEW ranked_{view} AS SELECT *,CASE WHEN regexp_full_match({team_column},'[0-9]+TM') OR {team_column}='TOT' THEN 0 ELSE 1 END source_rank FROM {view}")
        db.execute(f"CREATE TEMP VIEW selected_{view} AS SELECT * FROM ranked_{view} QUALIFY source_rank=min(source_rank) OVER(PARTITION BY season,pfr_id) "
                   "AND count(*) OVER(PARTITION BY season,pfr_id,source_rank)=1")
        db.execute(f"INSERT INTO nflverse_meta.enrichment_ambiguities SELECT {quote(view)},season,canonical(NULL,NULL,pfr_id),count(*),'multiple team rows without unique aggregate; rate not averaged' "
                   f"FROM {view} s WHERE NOT EXISTS(SELECT 1 FROM selected_{view} t WHERE t.season=s.season AND t.pfr_id=s.pfr_id) GROUP BY season,pfr_id")
        add_metric_rows(db,"selected_"+view,view,columns,identity="canonical(NULL,NULL,pfr_id)")
    # Event measurements are repeated as context on each observed player season,
    # clearly labeled by event year; they never enter player_metrics/career sums.
    db.execute("CREATE TEMP VIEW draft_context AS SELECT p.id,p.season AS serving_season,d.* FROM football_staging.players p "
               "JOIN mapped_draft_picks d ON p.id=d.resolved_id "
               "QUALIFY row_number() OVER(PARTITION BY p.id,p.season ORDER BY d.season,d.pick)=1")
    for column,key,label in [("season","draftYear","Draft year"),("round","draftRound","Draft round"),("pick","draftPick","Overall draft pick")]:
        db.execute(f"INSERT INTO enrichment_observations SELECT id,serving_season,'draft',{quote(key)},{quote(label)}||' ('||season::VARCHAR||')',"
                   f"{identifier(column)}::DOUBLE,_asset_id,0 FROM draft_context WHERE {identifier(column)} IS NOT NULL")
    db.execute("CREATE TEMP VIEW combine_context AS SELECT p.id,p.season AS serving_season,c.* FROM football_staging.players p "
               "JOIN mapped_combine c ON p.id=c.resolved_id "
               "QUALIFY row_number() OVER(PARTITION BY p.id,p.season ORDER BY c.season DESC,c._asset_id)=1")
    for column,key,label in [("forty","fortyYardDash","40-yard dash (seconds)"),("bench","benchPress","Bench press (reps)"),("vertical","verticalJump","Vertical jump (inches)"),
                             ("broad_jump","broadJump","Broad jump (inches)"),("cone","threeCone","Three-cone drill (seconds)"),("shuttle","shuttle","20-yard shuttle (seconds)")]:
        db.execute(f"INSERT INTO enrichment_observations SELECT id,serving_season,'combine',{quote(key)},{quote(label)}||' ('||season::VARCHAR||')',"
                   f"{identifier(column)}::DOUBLE,_asset_id,0 FROM combine_context WHERE {identifier(column)} IS NOT NULL")
    for column,key,label in [("offense_snaps","offenseSnaps","Offensive snaps (observed REG games)"),("defense_snaps","defenseSnaps","Defensive snaps (observed REG games)"),("st_snaps","specialTeamsSnaps","Special teams snaps (observed REG games)")]:
        db.execute(f"INSERT INTO enrichment_observations SELECT player_id,season,'snaps',{quote(key)},{quote(label)},sum({column}),min(_asset_id),0 "
                   f"FROM matched_snaps WHERE game_type='REG' AND player_id IS NOT NULL GROUP BY player_id,season HAVING count({column})>0")
    db.execute("CREATE TABLE nflverse_meta.enrichment_quality_flags AS SELECT player_id,season,category,key,value,asset_id,"
               "CASE WHEN NOT isfinite(value) THEN 'nonfinite source value; excluded from serving' ELSE 'percentage outside 0–100; source observation retained' END reason "
               "FROM enrichment_observations WHERE NOT isfinite(value) OR ((lower(label) LIKE '%percentage%' OR strpos(label,'(%)')>0) AND (value<0 OR value>100) AND key NOT LIKE '%above_expectation%')")
    db.execute("DELETE FROM enrichment_observations WHERE NOT isfinite(value)")
    db.execute("CREATE TABLE football_analytics.player_enrichment AS WITH selected AS (SELECT * FROM enrichment_observations "
               "QUALIFY row_number() OVER(PARTITION BY player_id,season,category,key ORDER BY priority,asset_id)=1), "
               "metrics AS (SELECT player_id,season,to_json(list(json_object('category',category,'key',key,'label',label,'value',value,'displayValue',printf('%g',value)) ORDER BY category,key)) metrics "
               "FROM selected GROUP BY player_id,season), input_assets AS (SELECT player_id,season,asset_id FROM selected UNION "
               "SELECT player_id,season,asset_id FROM nflverse_meta.biography_provenance), sources AS (SELECT i.player_id,i.season,"
               "to_json(list(DISTINCT json_object('name','nflverse '||a.family,'url',a.source_url,'retrievedAt',a.retrieved_at::VARCHAR,'rows',a.rows,"
               "'license','CC-BY-4.0; nflverse and original sources. Images retain third-party rights.'))) sources "
               "FROM input_assets i JOIN nflverse_meta.assets a USING(asset_id) GROUP BY i.player_id,i.season) "
               "SELECT p.id player_id,p.season,coalesce(m.metrics,'[]'::JSON) metrics,coalesce(s.sources,'[]'::JSON) sources "
               "FROM football_analytics.players p LEFT JOIN metrics m ON m.player_id=p.id AND m.season=p.season LEFT JOIN sources s ON s.player_id=p.id AND s.season=p.season")


def finalize(db, results):
    db.execute("CREATE TABLE football_analytics.player_aliases AS SELECT alias_id,min(player_id) player_id FROM alias_candidates c "
               "WHERE alias_id IS NOT NULL AND player_id IS NOT NULL AND EXISTS(SELECT 1 FROM football_analytics.players p WHERE p.id=c.player_id) "
               "GROUP BY alias_id HAVING count(DISTINCT player_id)=1")
    db.execute("CREATE TABLE football_analytics.game_aliases AS SELECT espn(espn) alias_id,min(game_id) game_id FROM schedules "
               "WHERE espn(espn) IS NOT NULL AND game_id IN(SELECT id FROM football_staging.games) GROUP BY espn(espn) HAVING count(DISTINCT game_id)=1")
    db.execute("CREATE TABLE football_analytics.season_catalog AS WITH years AS (SELECT season FROM football_analytics.players UNION SELECT season FROM football_staging.games), "
               "source_ids AS (SELECT season,asset_id FROM nflverse_meta.biography_provenance UNION SELECT season,asset_id FROM enrichment_observations UNION SELECT g.season,a.asset_id FROM years g "
               "JOIN nflverse_meta.assets a ON a.family IN('schedules','teams','players') AND a.repository='nflverse-data'), "
               "sources AS (SELECT i.season,to_json(list(DISTINCT json_object('name','nflverse '||a.family,'url',a.source_url,'retrievedAt',a.retrieved_at::VARCHAR,'rows',a.rows,"
               "'license','CC-BY-4.0; nflverse and original sources. Images retain third-party rights.'))) sources "
               "FROM source_ids i JOIN nflverse_meta.assets a USING(asset_id) GROUP BY i.season) "
               "SELECT y.season,EXISTS(SELECT 1 FROM football_staging.games g WHERE g.season=y.season) has_schedule,"
               "(SELECT count(*) FROM football_analytics.players p WHERE p.season=y.season) player_count,"
               "(SELECT count(*) FROM football_staging.teams t WHERE t.season=y.season) team_count,s.sources FROM years y JOIN sources s USING(season)")
    memberships = "SELECT season,id player_id,team_id FROM resolved_rosters WHERE team_id IS NOT NULL UNION SELECT season,player_id,team_id FROM football_staging.game_players UNION SELECT season,id,team_id FROM football_staging.players WHERE team_id IS NOT NULL"
    totals = ",".join(f"sum(try_cast((j.value->>'value') AS DOUBLE)) FILTER(WHERE (j.value->>'key')={quote(key)}) AS {identifier(field)}" for field,key in STATS.items())
    stats_json = ",".join(quote(field)+",s."+identifier(field) for field in STATS)
    db.execute("CREATE TABLE football_analytics.team_players AS WITH membership AS (" + memberships + "), "
               "stats AS (SELECT p.season,p.team_id,p.player_id,"+totals+" FROM football_staging.game_players p,json_each(p.metrics) j WHERE p.season_type=2 GROUP BY 1,2,3), "
               "appearances AS (SELECT season,team_id,player_id,count(DISTINCT game_id) games FROM football_staging.game_players WHERE season_type=2 GROUP BY 1,2,3) "
               "SELECT m.season,m.team_id,m.player_id,json_merge_patch(p.payload,json_object('team',m.team_id)) payload "
               "FROM membership m JOIN football_analytics.players p ON p.id=m.player_id AND p.season=m.season "
               "JOIN football_staging.teams t ON t.id=m.team_id AND t.season=m.season")
    # json_merge_patch deletes null keys, so reconstruct all required stat keys after
    # dropping full-season values. This deliberately does not copy another team's totals.
    db.execute("CREATE TEMP TABLE team_player_stats AS SELECT p.season,p.team_id,p.player_id,"+totals+" FROM football_staging.game_players p,json_each(p.metrics) j WHERE p.season_type=2 GROUP BY 1,2,3")
    db.execute("CREATE TEMP TABLE team_appearances AS SELECT season,team_id,player_id,count(DISTINCT game_id) games FROM football_staging.game_players WHERE season_type=2 GROUP BY 1,2,3")
    base_fields = ["id","name","position","team","jersey","height","weight","college","headshot","status","season"]
    json_base = ",".join(quote(k)+",p.payload->"+quote(k) for k in base_fields)
    db.execute("UPDATE football_analytics.team_players p SET payload=json_object("+json_base+",'games',a.games,"+stats_json+",'fantasyPoints',NULL,'rating',NULL) "
               "FROM (SELECT p.season,p.team_id,p.player_id,s.* EXCLUDE(season,team_id,player_id) FROM football_analytics.team_players p LEFT JOIN team_player_stats s USING(season,team_id,player_id)) s "
               "LEFT JOIN team_appearances a USING(season,team_id,player_id) WHERE p.season=s.season AND p.team_id=s.team_id AND p.player_id=s.player_id")
    summaries(db)
    serving_variants = ["nflverse_data__"+v for v in EXTRA_VIEWS.values()]
    db.execute("CREATE TABLE nflverse_meta.source_usage AS SELECT a.repository,a.family,a.variant,sum(a.rows) source_rows,"
               "CASE WHEN a.variant IN(SELECT variant FROM nflverse_meta.serving_inputs) OR a.variant IN ("+",".join(map(quote,serving_variants))+") THEN 'serving' ELSE 'raw_only' END status,"
               "CASE WHEN (a.license->>'id')<>'CC-BY-4.0' THEN 'License boundary: retained privately, excluded from serving.' "
               "WHEN a.family IN('injuries','depth_charts','contracts','trades','officials') THEN 'Available raw context; not season performance totals. No fabricated current status or contract valuation.' "
               "WHEN a.variant IN(SELECT variant FROM nflverse_meta.serving_inputs) OR a.variant IN ("+",".join(map(quote,serving_variants))+") THEN 'Selected canonical input; source precedence and identity exceptions audited separately.' "
               "ELSE 'Overlapping/versioned or specialized source retained raw; do not sum with canonical weekly facts.' END note "
               "FROM nflverse_meta.assets a GROUP BY a.repository,a.family,a.variant,(a.license->>'id')")
    db.execute("CREATE TABLE nflverse_meta.coverage_audit AS SELECT season,count(*) player_seasons,"
               "count(*) FILTER(WHERE starts_with(id,'roster-')) local_identity_players,"
               "count(*) FILTER(WHERE (payload->>'height') IS NULL) missing_height,"
               "count(*) FILTER(WHERE (payload->>'weight') IS NULL) missing_weight,"
               "count(*) FILTER(WHERE (payload->>'college') IS NULL) missing_college,"
               "count(*) FILTER(WHERE (payload->>'headshot') IS NULL) missing_headshot "
               "FROM football_analytics.players GROUP BY season")
    db.execute("CREATE TABLE nflverse_meta.publication_counts AS SELECT 'player_seasons' metric,count(*) AS value FROM football_analytics.players "
               "UNION ALL SELECT 'roster_only_player_seasons',count(*) FROM football_analytics.players WHERE season NOT IN(SELECT season FROM football_staging.games) "
               "UNION ALL SELECT 'team_memberships',count(*) FROM football_analytics.team_players "
               "UNION ALL SELECT 'enriched_player_seasons',count(*) FROM football_analytics.player_enrichment WHERE json_array_length(metrics)>0 "
               "UNION ALL SELECT 'zero_snap_rows_not_appearances',count(*) FROM matched_snaps WHERE coalesce(offense_snaps,0)=0 AND coalesce(defense_snaps,0)=0 AND coalesce(st_snaps,0)=0")


def summaries(db):
    keys = {"soloTackles":"Solo tackles", "sacks":"Sacks", "defensiveInterceptions":"Interceptions", "fieldGoalsMade":"Field goals made", "fieldGoalAttempts":"Field goal attempts",
            "punts":"Punts", "puntYards":"Punt yards", "offenseSnaps":"Offensive snaps", "defenseSnaps":"Defensive snaps", "specialTeamsSnaps":"Special teams snaps"}
    db.execute("CREATE TEMP TABLE summary_keys(key VARCHAR,label VARCHAR,priority INTEGER)")
    db.executemany("INSERT INTO summary_keys VALUES (?,?,?)",[(key,label,i) for i,(key,label) in enumerate(keys.items())])
    db.execute("CREATE TEMP TABLE summary_facts AS SELECT p.season,p.player_id,p.team_id,(j.value->>'category') category,k.key,k.label,k.priority,"
               "sum(try_cast((j.value->>'value') AS DOUBLE)) AS value FROM football_staging.game_players p,json_each(p.metrics) j "
               "JOIN summary_keys k ON k.key=(j.value->>'key') WHERE p.season_type=2 GROUP BY 1,2,3,4,5,6,7")
    for table, team in [("football_analytics.players",False),("football_analytics.team_players",True)]:
        grouping="season,player_id,team_id" if team else "season,player_id"
        id_column="player_id" if team else "id"
        db.execute("CREATE OR REPLACE TEMP TABLE compact_summary AS SELECT "+grouping+",to_json(list(json_object('category',category,'key',key,'label',label,'value',value,'displayValue',printf('%g',value)) ORDER BY priority)) metrics "
                   "FROM (SELECT "+grouping+",category,key,label,priority,sum(value) AS value FROM summary_facts GROUP BY ALL) GROUP BY "+grouping)
        db.execute(f"UPDATE {table} p SET payload=json_merge_patch(p.payload,json_object('summaryMetrics',s.metrics)) FROM compact_summary s "
                   f"WHERE p.season=s.season AND p.{id_column}=s.player_id"+(" AND p.team_id=s.team_id" if team else ""))
