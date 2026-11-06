-- NFLverse serving model. Executed in order by model.ts.
CREATE SCHEMA IF NOT EXISTS football_raw;

-- statement
CREATE SCHEMA IF NOT EXISTS football_staging;

-- statement
CREATE SCHEMA IF NOT EXISTS football_analytics;

-- statement
CREATE TEMP VIEW schedules AS SELECT * FROM nflverse_raw."nflverse_data__schedules__games";

-- statement
CREATE TEMP VIEW pbp AS SELECT * FROM nflverse_raw."nflverse_data__pbp__play_by_play_year";

-- statement
CREATE TEMP VIEW teams AS SELECT * FROM nflverse_raw."nflverse_data__teams__teams_colors_logos";

-- statement
CREATE TEMP VIEW stats_team AS SELECT * FROM nflverse_raw."nflverse_data__stats_team__stats_team_week_year";

-- statement
CREATE TEMP VIEW stats_player AS SELECT * FROM nflverse_raw."nflverse_data__stats_player__stats_player_week_year";

-- statement
CREATE TEMP VIEW players AS SELECT * FROM nflverse_raw."nflverse_data__players__players";

-- statement
CREATE TEMP VIEW rosters AS SELECT * FROM nflverse_raw."nflverse_data__rosters__roster_year";

-- statement
CREATE TABLE nflverse_meta.serving_inputs(family VARCHAR, variant VARCHAR, license VARCHAR);

-- statement
INSERT INTO nflverse_meta.serving_inputs VALUES ('schedules','nflverse_data__schedules__games', 'CC-BY-4.0');

-- statement
INSERT INTO nflverse_meta.serving_inputs VALUES ('pbp','nflverse_data__pbp__play_by_play_year', 'CC-BY-4.0');

-- statement
INSERT INTO nflverse_meta.serving_inputs VALUES ('teams','nflverse_data__teams__teams_colors_logos', 'CC-BY-4.0');

-- statement
INSERT INTO nflverse_meta.serving_inputs VALUES ('stats_team','nflverse_data__stats_team__stats_team_week_year', 'CC-BY-4.0');

-- statement
INSERT INTO nflverse_meta.serving_inputs VALUES ('stats_player','nflverse_data__stats_player__stats_player_week_year', 'CC-BY-4.0');

-- statement
INSERT INTO nflverse_meta.serving_inputs VALUES ('players','nflverse_data__players__players', 'CC-BY-4.0');

-- statement
INSERT INTO nflverse_meta.serving_inputs VALUES ('rosters','nflverse_data__rosters__roster_year', 'CC-BY-4.0');

-- statement
CREATE TABLE nflverse_meta.team_crosswalk(abbreviation VARCHAR PRIMARY KEY, espn_id VARCHAR, source_url VARCHAR);

-- statement
INSERT INTO nflverse_meta.team_crosswalk VALUES ('ARI','22','https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams?limit=100');

-- statement
INSERT INTO nflverse_meta.team_crosswalk VALUES ('ATL','1','https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams?limit=100');

-- statement
INSERT INTO nflverse_meta.team_crosswalk VALUES ('BAL','33','https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams?limit=100');

-- statement
INSERT INTO nflverse_meta.team_crosswalk VALUES ('BUF','2','https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams?limit=100');

-- statement
INSERT INTO nflverse_meta.team_crosswalk VALUES ('CAR','29','https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams?limit=100');

-- statement
INSERT INTO nflverse_meta.team_crosswalk VALUES ('CHI','3','https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams?limit=100');

-- statement
INSERT INTO nflverse_meta.team_crosswalk VALUES ('CIN','4','https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams?limit=100');

-- statement
INSERT INTO nflverse_meta.team_crosswalk VALUES ('CLE','5','https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams?limit=100');

-- statement
INSERT INTO nflverse_meta.team_crosswalk VALUES ('DAL','6','https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams?limit=100');

-- statement
INSERT INTO nflverse_meta.team_crosswalk VALUES ('DEN','7','https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams?limit=100');

-- statement
INSERT INTO nflverse_meta.team_crosswalk VALUES ('DET','8','https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams?limit=100');

-- statement
INSERT INTO nflverse_meta.team_crosswalk VALUES ('GB','9','https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams?limit=100');

-- statement
INSERT INTO nflverse_meta.team_crosswalk VALUES ('HOU','34','https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams?limit=100');

-- statement
INSERT INTO nflverse_meta.team_crosswalk VALUES ('IND','11','https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams?limit=100');

-- statement
INSERT INTO nflverse_meta.team_crosswalk VALUES ('JAX','30','https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams?limit=100');

-- statement
INSERT INTO nflverse_meta.team_crosswalk VALUES ('KC','12','https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams?limit=100');

-- statement
INSERT INTO nflverse_meta.team_crosswalk VALUES ('LV','13','https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams?limit=100');

-- statement
INSERT INTO nflverse_meta.team_crosswalk VALUES ('LAC','24','https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams?limit=100');

-- statement
INSERT INTO nflverse_meta.team_crosswalk VALUES ('LAR','14','https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams?limit=100');

-- statement
INSERT INTO nflverse_meta.team_crosswalk VALUES ('MIA','15','https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams?limit=100');

-- statement
INSERT INTO nflverse_meta.team_crosswalk VALUES ('MIN','16','https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams?limit=100');

-- statement
INSERT INTO nflverse_meta.team_crosswalk VALUES ('NE','17','https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams?limit=100');

-- statement
INSERT INTO nflverse_meta.team_crosswalk VALUES ('NO','18','https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams?limit=100');

-- statement
INSERT INTO nflverse_meta.team_crosswalk VALUES ('NYG','19','https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams?limit=100');

-- statement
INSERT INTO nflverse_meta.team_crosswalk VALUES ('NYJ','20','https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams?limit=100');

-- statement
INSERT INTO nflverse_meta.team_crosswalk VALUES ('PHI','21','https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams?limit=100');

-- statement
INSERT INTO nflverse_meta.team_crosswalk VALUES ('PIT','23','https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams?limit=100');

-- statement
INSERT INTO nflverse_meta.team_crosswalk VALUES ('SF','25','https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams?limit=100');

-- statement
INSERT INTO nflverse_meta.team_crosswalk VALUES ('SEA','26','https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams?limit=100');

-- statement
INSERT INTO nflverse_meta.team_crosswalk VALUES ('TB','27','https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams?limit=100');

-- statement
INSERT INTO nflverse_meta.team_crosswalk VALUES ('TEN','10','https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams?limit=100');

-- statement
INSERT INTO nflverse_meta.team_crosswalk VALUES ('WSH','28','https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams?limit=100');

-- statement
INSERT INTO nflverse_meta.team_crosswalk VALUES ('WAS','28','https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams?limit=100');

-- statement
INSERT INTO nflverse_meta.team_crosswalk VALUES ('LA','14','https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams?limit=100');

-- statement
INSERT INTO nflverse_meta.team_crosswalk VALUES ('STL','14','https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams?limit=100');

-- statement
INSERT INTO nflverse_meta.team_crosswalk VALUES ('OAK','13','https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams?limit=100');

-- statement
INSERT INTO nflverse_meta.team_crosswalk VALUES ('SD','24','https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams?limit=100');

-- statement
INSERT INTO nflverse_meta.team_crosswalk VALUES ('JAC','30','https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams?limit=100');

-- statement
CREATE TEMP MACRO espn(v) AS CASE WHEN regexp_full_match(v::VARCHAR,'[0-9]{1,12}') AND try_cast(v AS BIGINT)>0 THEN try_cast(v AS BIGINT)::VARCHAR END;

-- statement
CREATE TEMP MACRO playerid(v) AS CASE WHEN regexp_full_match(v::VARCHAR,'00-[0-9]{7}') THEN v::VARCHAR END;

-- statement
CREATE TEMP MACRO teamid(v) AS (SELECT espn_id FROM nflverse_meta.team_crosswalk WHERE abbreviation=v);

-- statement
CREATE TEMP MACRO stype(v) AS CASE WHEN v='REG' THEN 2 WHEN v='PRE' THEN 1 ELSE 3 END;

-- statement
CREATE TABLE nflverse_meta.identity_candidates AS SELECT DISTINCT gsis_id,espn(espn_id) AS espn_id FROM (SELECT gsis_id,espn_id FROM players UNION ALL SELECT gsis_id,espn_id FROM rosters) WHERE gsis_id IS NOT NULL AND espn(espn_id) IS NOT NULL;

-- statement
CREATE TABLE nflverse_meta.player_crosswalk AS WITH a AS (SELECT gsis_id,min(espn_id) AS espn_id FROM nflverse_meta.identity_candidates GROUP BY gsis_id HAVING count(DISTINCT espn_id)=1), b AS (SELECT espn_id FROM nflverse_meta.identity_candidates GROUP BY espn_id HAVING count(DISTINCT gsis_id)=1) SELECT a.* FROM a JOIN b USING(espn_id);

-- statement
CREATE TABLE nflverse_meta.exclusions(kind VARCHAR, season INTEGER, entity_id VARCHAR, reason VARCHAR, rows BIGINT);

-- statement
CREATE TABLE nflverse_meta.espn_identity_gaps AS SELECT 'player_identity' AS kind,NULL::INTEGER AS season,p.gsis_id AS entity_id,CASE WHEN count(c.espn_id)=0 THEN 'no_espn_alias' ELSE 'ambiguous_crosswalk' END AS reason,1 AS rows FROM players p LEFT JOIN nflverse_meta.player_crosswalk x USING(gsis_id) LEFT JOIN nflverse_meta.identity_candidates c USING(gsis_id) WHERE x.espn_id IS NULL GROUP BY p.gsis_id;

-- statement
CREATE TEMP TABLE schedule AS SELECT s.*,s.game_id AS id,stype(game_type) AS season_type,teamid(home_team) AS home_id,teamid(away_team) AS away_id FROM schedules s;

-- statement
-- check: schedule_unique
SELECT count(*) FROM (SELECT game_id FROM schedule GROUP BY game_id HAVING count(*)>1);

-- statement
CREATE TABLE nflverse_meta.game_identity_collisions AS SELECT s.* FROM schedule s JOIN (SELECT id FROM schedule WHERE id IS NOT NULL GROUP BY id HAVING count(*)>1) c USING(id);

-- statement
INSERT INTO nflverse_meta.exclusions SELECT 'game',season,game_id,'ambiguous_serving_game_id',1 FROM nflverse_meta.game_identity_collisions;

-- statement
INSERT INTO nflverse_meta.exclusions SELECT 'game',season,game_id,'missing_nflverse_game_or_team_id',1 FROM schedule WHERE id IS NULL OR home_id IS NULL OR away_id IS NULL;

-- statement
CREATE TEMP TABLE games AS SELECT *,json_object('id',id,'season',season,'week',week,'seasonType',CASE WHEN season_type=2 THEN 'REG' WHEN season_type=1 THEN 'PRE' ELSE 'POST' END,'date',CASE WHEN gametime IS NOT NULL THEN strftime(try_cast(gameday||' '||gametime AS TIMESTAMP) AT TIME ZONE 'America/New_York' AT TIME ZONE 'UTC','%Y-%m-%dT%H:%M:%SZ') ELSE gameday END,'awayTeam',away_id,'homeTeam',home_id,'awayScore',away_score,'homeScore',home_score,'completed',home_score IS NOT NULL AND away_score IS NOT NULL,'status',CASE WHEN home_score IS NOT NULL AND away_score IS NOT NULL THEN 'Final' ELSE 'Scheduled / result unavailable' END) AS payload FROM schedule WHERE id IS NOT NULL AND home_id IS NOT NULL AND away_id IS NOT NULL;

-- statement
CREATE TEMP TABLE team_seasons AS SELECT season,home_team AS abbr FROM games UNION SELECT season,away_team FROM games;

-- statement
INSERT INTO football_staging.teams SELECT teamid(t.abbr),t.season,json_object('id',teamid(t.abbr),'name',r.team_name,'abbreviation',t.abbr,'conference',r.team_conf,'division',r.team_division,'logo',r.team_logo_espn,'color',r.team_color,'alternateColor',r.team_color2) FROM team_seasons t JOIN teams r ON r.team_abbr=t.abbr QUALIFY row_number() OVER(PARTITION BY t.season,teamid(t.abbr) ORDER BY t.abbr)=1;

-- statement
-- check: stats_player_grain
SELECT count(*) FROM (SELECT game_id,player_id,team FROM stats_player GROUP BY game_id,player_id,team HAVING count(*)>1);

-- statement
-- check: stats_team_grain
SELECT count(*) FROM (SELECT game_id,team FROM stats_team GROUP BY game_id,team HAVING count(*)>1);

-- statement
CREATE TEMP TABLE player_games AS SELECT s.*,playerid(s.player_id) AS id,teamid(s.team) AS team_id,g.id AS serving_game_id FROM stats_player s LEFT JOIN nflverse_meta.player_crosswalk x ON x.gsis_id=s.player_id LEFT JOIN games g ON g.game_id=s.game_id;

-- statement
INSERT INTO nflverse_meta.exclusions SELECT 'player_game',season,coalesce(player_id,'NULL'),CASE WHEN id IS NULL THEN 'missing_native_player_id' WHEN serving_game_id IS NULL THEN 'no_serving_schedule' ELSE 'unmapped_team' END,count(*) FROM player_games WHERE id IS NULL OR serving_game_id IS NULL OR team_id IS NULL GROUP BY ALL;

-- statement
CREATE TEMP TABLE latest_player_game AS SELECT * FROM player_games WHERE id IS NOT NULL AND serving_game_id IS NOT NULL QUALIFY row_number() OVER(PARTITION BY season,id ORDER BY week DESC,game_id DESC,team)=1;

-- statement
CREATE TEMP VIEW weekly_rosters AS SELECT * FROM nflverse_raw.nflverse_data__weekly_rosters__roster_weekly_year;

-- statement
-- check: source_contract_79
SELECT count(*) FROM nflverse_meta.assets WHERE variant='nflverse_data__weekly_rosters__roster_weekly_year' AND (license->>'id')<>'CC-BY-4.0';

-- statement
CREATE TEMP VIEW pfr_rosters AS SELECT * FROM nflverse_raw.nflverse_data__misc__pfr_rosters;

-- statement
-- check: source_contract_81
SELECT count(*) FROM nflverse_meta.assets WHERE variant='nflverse_data__misc__pfr_rosters' AND (license->>'id')<>'CC-BY-4.0';

-- statement
CREATE TEMP VIEW draft_picks AS SELECT * FROM nflverse_raw.nflverse_data__draft_picks__draft_picks;

-- statement
-- check: source_contract_83
SELECT count(*) FROM nflverse_meta.assets WHERE variant='nflverse_data__draft_picks__draft_picks' AND (license->>'id')<>'CC-BY-4.0';

-- statement
CREATE TEMP VIEW combine AS SELECT * FROM nflverse_raw.nflverse_data__combine__combine;

-- statement
-- check: source_contract_85
SELECT count(*) FROM nflverse_meta.assets WHERE variant='nflverse_data__combine__combine' AND (license->>'id')<>'CC-BY-4.0';

-- statement
CREATE TEMP VIEW snap_counts AS SELECT * FROM nflverse_raw.nflverse_data__snap_counts__snap_counts_year;

-- statement
-- check: source_contract_87
SELECT count(*) FROM nflverse_meta.assets WHERE variant='nflverse_data__snap_counts__snap_counts_year' AND (license->>'id')<>'CC-BY-4.0';

-- statement
CREATE TEMP VIEW ngs_passing AS SELECT * FROM nflverse_raw.nflverse_data__nextgen_stats__ngs_passing;

-- statement
-- check: source_contract_89
SELECT count(*) FROM nflverse_meta.assets WHERE variant='nflverse_data__nextgen_stats__ngs_passing' AND (license->>'id')<>'CC-BY-4.0';

-- statement
CREATE TEMP VIEW ngs_receiving AS SELECT * FROM nflverse_raw.nflverse_data__nextgen_stats__ngs_receiving;

-- statement
-- check: source_contract_91
SELECT count(*) FROM nflverse_meta.assets WHERE variant='nflverse_data__nextgen_stats__ngs_receiving' AND (license->>'id')<>'CC-BY-4.0';

-- statement
CREATE TEMP VIEW ngs_rushing AS SELECT * FROM nflverse_raw.nflverse_data__nextgen_stats__ngs_rushing;

-- statement
-- check: source_contract_93
SELECT count(*) FROM nflverse_meta.assets WHERE variant='nflverse_data__nextgen_stats__ngs_rushing' AND (license->>'id')<>'CC-BY-4.0';

-- statement
CREATE TEMP VIEW pfr_passing AS SELECT * FROM nflverse_raw.nflverse_data__pfr_advstats__advstats_season_pass;

-- statement
-- check: source_contract_95
SELECT count(*) FROM nflverse_meta.assets WHERE variant='nflverse_data__pfr_advstats__advstats_season_pass' AND (license->>'id')<>'CC-BY-4.0';

-- statement
CREATE TEMP VIEW pfr_receiving AS SELECT * FROM nflverse_raw.nflverse_data__pfr_advstats__advstats_season_rec;

-- statement
-- check: source_contract_97
SELECT count(*) FROM nflverse_meta.assets WHERE variant='nflverse_data__pfr_advstats__advstats_season_rec' AND (license->>'id')<>'CC-BY-4.0';

-- statement
CREATE TEMP VIEW pfr_rushing AS SELECT * FROM nflverse_raw.nflverse_data__pfr_advstats__advstats_season_rush;

-- statement
-- check: source_contract_99
SELECT count(*) FROM nflverse_meta.assets WHERE variant='nflverse_data__pfr_advstats__advstats_season_rush' AND (license->>'id')<>'CC-BY-4.0';

-- statement
CREATE TEMP VIEW pfr_defensive AS SELECT * FROM nflverse_raw.nflverse_data__pfr_advstats__advstats_season_def;

-- statement
-- check: source_contract_101
SELECT count(*) FROM nflverse_meta.assets WHERE variant='nflverse_data__pfr_advstats__advstats_season_def' AND (license->>'id')<>'CC-BY-4.0';

-- statement
CREATE TEMP MACRO clean(v) AS nullif(trim(v::VARCHAR),'');

-- statement
CREATE TEMP MACRO pname(v) AS lower(trim(regexp_replace(v::VARCHAR,'[[:space:]]+',' ','g')));

-- statement
CREATE TEMP MACRO pfrid(v) AS CASE WHEN regexp_full_match(v::VARCHAR,'[A-Za-z0-9]{1,20}') THEN v::VARCHAR END;

-- statement
CREATE TEMP TABLE identity_rows AS SELECT gsis_id,espn_id,pfr_id,display_name AS name,try_cast(birth_date AS DATE) birth_date FROM players UNION SELECT gsis_id,espn_id,pfr_id,full_name,birth_date FROM rosters UNION SELECT gsis_id,espn_id,pfr_id,full_name,birth_date FROM weekly_rosters UNION SELECT gsis_id,NULL,pfr_player_id,pfr_player_name,NULL FROM draft_picks UNION SELECT NULL,NULL,pfr_player_id,player,try_cast(birth_date AS DATE) FROM pfr_rosters;

-- statement
CREATE TEMP TABLE direct_alias_candidates AS SELECT DISTINCT playerid(gsis_id) player_id,unnest([CASE WHEN espn(espn_id) IS NOT NULL THEN 'espn-'||espn(espn_id) END,CASE WHEN pfrid(pfr_id) IS NOT NULL THEN 'pfr-'||pfrid(pfr_id) END]) alias_id FROM identity_rows WHERE playerid(gsis_id) IS NOT NULL;

-- statement
CREATE TABLE nflverse_meta.identity_alias_conflicts AS SELECT alias_id,list(DISTINCT player_id ORDER BY player_id) candidate_ids FROM direct_alias_candidates WHERE alias_id IS NOT NULL GROUP BY alias_id HAVING count(DISTINCT player_id)>1;

-- statement
CREATE TEMP TABLE unique_direct_aliases AS SELECT alias_id,min(player_id) player_id FROM direct_alias_candidates WHERE alias_id IS NOT NULL GROUP BY alias_id HAVING count(DISTINCT player_id)=1;

-- statement
CREATE TEMP MACRO canonical(g,e,p) AS coalesce(playerid(g),(SELECT player_id FROM unique_direct_aliases WHERE alias_id='pfr-'||pfrid(p)),(SELECT player_id FROM unique_direct_aliases WHERE alias_id='espn-'||espn(e)),CASE WHEN pfrid(p) IS NOT NULL AND NOT EXISTS(SELECT 1 FROM nflverse_meta.identity_alias_conflicts WHERE alias_id='pfr-'||pfrid(p)) THEN 'pfr-'||pfrid(p) END,CASE WHEN espn(e) IS NOT NULL AND NOT EXISTS(SELECT 1 FROM nflverse_meta.identity_alias_conflicts WHERE alias_id='espn-'||espn(e)) THEN 'espn-'||espn(e) END);

-- statement
CREATE TEMP TABLE name_birth_candidates AS SELECT DISTINCT pname(name) name_key,birth_date,canonical(gsis_id,espn_id,pfr_id) player_id FROM identity_rows WHERE clean(name) IS NOT NULL AND birth_date IS NOT NULL AND canonical(gsis_id,espn_id,pfr_id) IS NOT NULL;

-- statement
CREATE TEMP TABLE unique_name_birth AS SELECT name_key,birth_date,min(player_id) player_id FROM name_birth_candidates GROUP BY name_key,birth_date HAVING count(DISTINCT player_id)=1;

-- statement
CREATE TABLE nflverse_meta.name_birth_conflicts AS SELECT name_key,birth_date,count(DISTINCT player_id) candidate_count FROM name_birth_candidates GROUP BY name_key,birth_date HAVING count(DISTINCT player_id)>1;

-- statement
CREATE TEMP MACRO rosterid(g,e,p,n,b,s,t) AS coalesce(canonical(g,e,p),(SELECT player_id FROM unique_name_birth WHERE name_key=pname(n) AND birth_date=try_cast(b AS DATE)),CASE WHEN clean(n) IS NOT NULL THEN 'roster-'||substr(sha256(CASE WHEN b IS NOT NULL THEN pname(n)||'|'||b::VARCHAR ELSE 'row|'||s::VARCHAR||'|'||coalesce(t,'unknown')||'|'||pname(n) END),1,20) END);

-- statement
CREATE TEMP MACRO rosterteam(t,s) AS CASE WHEN clean(t) IS NULL OR t IN ('FA','UNK','N/A') THEN NULL WHEN s IN (SELECT DISTINCT season FROM games) THEN teamid(t) WHEN regexp_full_match(t,'[A-Z0-9-]{1,8}') THEN 'historical-'||t END;

-- statement
CREATE TEMP TABLE all_rosters AS SELECT *,0 AS priority,'weekly_rosters' AS family FROM weekly_rosters UNION ALL BY NAME SELECT *,1 AS priority,'rosters' AS family FROM rosters;

-- statement
CREATE TEMP TABLE resolved_rosters AS SELECT *,rosterid(gsis_id,espn_id,pfr_id,full_name,birth_date,season,team) id,rosterteam(team,season) team_id,CASE WHEN canonical(gsis_id,espn_id,pfr_id) IS NOT NULL THEN 'external_id' WHEN EXISTS(SELECT 1 FROM unique_name_birth b WHERE b.name_key=pname(full_name) AND b.birth_date=all_rosters.birth_date) THEN 'unique_exact_name_birth_date' WHEN birth_date IS NOT NULL THEN 'local_name_birth_date' ELSE 'local_season_team_name' END identity_method FROM all_rosters;

-- statement
CREATE TABLE nflverse_meta.roster_identity_audit AS SELECT DISTINCT season,id,identity_method,gsis_id,espn_id,pfr_id,full_name,birth_date,team,_asset_id FROM resolved_rosters;

-- statement
CREATE TEMP TABLE alias_candidates AS SELECT DISTINCT canonical(gsis_id,espn_id,pfr_id) player_id,unnest([playerid(gsis_id),CASE WHEN espn(espn_id) IS NOT NULL THEN 'espn-'||espn(espn_id) END,espn(espn_id),CASE WHEN pfrid(pfr_id) IS NOT NULL THEN 'pfr-'||pfrid(pfr_id) END]) alias_id FROM identity_rows UNION SELECT DISTINCT id,unnest([playerid(gsis_id),CASE WHEN espn(espn_id) IS NOT NULL THEN 'espn-'||espn(espn_id) END,espn(espn_id),CASE WHEN pfrid(pfr_id) IS NOT NULL THEN 'pfr-'||pfrid(pfr_id) END]) FROM resolved_rosters;

-- statement
CREATE TEMP TABLE mapped_players AS SELECT *,canonical(gsis_id,espn_id,pfr_id) resolved_id FROM players;

-- statement
CREATE TEMP TABLE mapped_draft_picks AS SELECT *,canonical(gsis_id,NULL,pfr_player_id) resolved_id FROM draft_picks;

-- statement
CREATE TEMP TABLE mapped_combine AS SELECT *,canonical(NULL,NULL,pfr_id) resolved_id FROM combine;

-- statement
CREATE TEMP TABLE mapped_pfr_rosters AS SELECT *,canonical(NULL,NULL,pfr_player_id) resolved_id FROM pfr_rosters;

-- statement
INSERT INTO football_staging.teams SELECT DISTINCT r.team_id,r.season,json_object('id',r.team_id,'name',r.team||' (historical roster)','abbreviation',r.team,'conference',NULL,'division',NULL,'logo',NULL,'color',NULL,'alternateColor',NULL) FROM resolved_rosters r WHERE starts_with(r.team_id,'historical-');

-- statement
CREATE TEMP TABLE biography_candidates(id VARCHAR,season INTEGER,team_id VARCHAR,name VARCHAR,position VARCHAR,jersey INTEGER,height_inches DOUBLE,weight INTEGER,college VARCHAR,headshot VARCHAR,status VARCHAR,week INTEGER,priority INTEGER,family VARCHAR,asset_id VARCHAR);

-- statement
INSERT INTO biography_candidates SELECT id,season,team_id,clean(full_name),clean(position),try_cast(jersey_number AS INTEGER),CASE WHEN height BETWEEN 48 AND 96 THEN height END,CASE WHEN weight>0 THEN weight END,clean(college),clean(headshot_url),clean(status),coalesce(week,0),priority,family,_asset_id FROM resolved_rosters WHERE id IS NOT NULL;

-- statement
INSERT INTO biography_candidates SELECT id,season,team_id,coalesce(clean(player_display_name),clean(player_name)),clean(position),NULL,NULL,NULL,NULL,clean(headshot_url),NULL,week,2,'stats_player',_asset_id FROM latest_player_game WHERE id IS NOT NULL;

-- statement
CREATE TEMP TABLE observed_player_seasons AS SELECT DISTINCT id,season FROM biography_candidates UNION SELECT resolved_id,last_season FROM mapped_players WHERE last_season BETWEEN 1920 AND 2100;

-- statement
INSERT INTO biography_candidates SELECT p.resolved_id,s.season,CASE WHEN s.season=p.last_season THEN rosterteam(p.latest_team,s.season) END,clean(p.display_name),clean(p.position),CASE WHEN s.season=p.last_season THEN try_cast(p.jersey_number AS INTEGER) END,CASE WHEN p.height BETWEEN 48 AND 96 THEN p.height END,CASE WHEN p.weight>0 THEN p.weight END,clean(p.college_name),clean(p.headshot),CASE WHEN s.season=p.last_season THEN clean(p.status) END,0,3,'players',p._asset_id FROM mapped_players p JOIN observed_player_seasons s ON s.id=p.resolved_id;

-- statement
INSERT INTO biography_candidates SELECT r.resolved_id,r.season,rosterteam(r.nfl,r.season),clean(r.player),clean(r.pos),r.no,try_cast(split_part(r.ht,'-',1) AS DOUBLE)*12+try_cast(split_part(r.ht,'-',2) AS DOUBLE),try_cast(r.wt AS INTEGER),clean(r.college_univ),NULL,NULL,0,4,'misc',r._asset_id FROM mapped_pfr_rosters r WHERE r.resolved_id IS NOT NULL;

-- statement
INSERT INTO biography_candidates SELECT s.id,s.season,NULL,NULL,clean(c.pos),NULL,try_cast(split_part(c.ht,'-',1) AS DOUBLE)*12+try_cast(split_part(c.ht,'-',2) AS DOUBLE),try_cast(c.wt AS INTEGER),clean(c.school),NULL,NULL,0,5,'combine',c._asset_id FROM mapped_combine c JOIN observed_player_seasons s ON s.id=c.resolved_id;

-- statement
INSERT INTO biography_candidates SELECT s.id,s.season,NULL,NULL,clean(d.position),NULL,NULL,NULL,clean(d.college),NULL,NULL,0,6,'draft_picks',d._asset_id FROM mapped_draft_picks d JOIN observed_player_seasons s ON s.id=d.resolved_id;

-- statement
CREATE TEMP TABLE player_candidates AS SELECT id,season,first(name ORDER BY priority,week DESC,asset_id,team_id) FILTER(WHERE name IS NOT NULL) AS name,first(position ORDER BY priority,week DESC,asset_id,team_id) FILTER(WHERE position IS NOT NULL) AS position,first(team_id ORDER BY priority,week DESC,asset_id,team_id) FILTER(WHERE team_id IS NOT NULL) AS team_id,first(jersey ORDER BY priority,week DESC,asset_id,team_id) FILTER(WHERE jersey IS NOT NULL) AS jersey,first(height_inches ORDER BY priority,week DESC,asset_id,team_id) FILTER(WHERE height_inches IS NOT NULL) AS height_inches,first(weight ORDER BY priority,week DESC,asset_id,team_id) FILTER(WHERE weight IS NOT NULL) AS weight,first(college ORDER BY priority,week DESC,asset_id,team_id) FILTER(WHERE college IS NOT NULL) AS college,first(headshot ORDER BY priority,week DESC,asset_id,team_id) FILTER(WHERE headshot IS NOT NULL) AS headshot,first(status ORDER BY priority,week DESC,asset_id,team_id) FILTER(WHERE status IS NOT NULL) AS status FROM biography_candidates WHERE id IS NOT NULL GROUP BY id,season;

-- statement
ALTER TABLE player_candidates ADD COLUMN height VARCHAR;

-- statement
UPDATE player_candidates SET height=CASE WHEN height_inches BETWEEN 48 AND 96 THEN floor(height_inches/12)::INTEGER::VARCHAR||chr(39)||' '||printf('%g',round((height_inches%12)::DOUBLE,2))||chr(34) END;

-- statement
INSERT INTO football_staging.players SELECT id,season,team_id,json_object('id',id,'name',coalesce(name,'Unknown player'),'position',coalesce(position,'UNK'),'team',team_id,'jersey',jersey,'height',height,'weight',weight,'college',college,'headshot',headshot,'status',status,'season',season,'games',NULL,'passingYards',NULL,'passingTds',NULL,'interceptions',NULL,'rushingYards',NULL,'rushingTds',NULL,'receivingYards',NULL,'receivingTds',NULL,'receptions',NULL,'targets',NULL,'fantasyPoints',NULL,'rating',NULL),'nflverse_reconciled',current_timestamp FROM player_candidates;

-- statement
CREATE TABLE nflverse_meta.biography_provenance(season INTEGER,player_id VARCHAR,field VARCHAR,family VARCHAR,asset_id VARCHAR);

-- statement
INSERT INTO nflverse_meta.biography_provenance SELECT season,id,'name',first(family ORDER BY priority,week DESC,asset_id,team_id),first(asset_id ORDER BY priority,week DESC,asset_id,team_id) FROM biography_candidates WHERE name IS NOT NULL GROUP BY season,id;

-- statement
INSERT INTO nflverse_meta.biography_provenance SELECT season,id,'position',first(family ORDER BY priority,week DESC,asset_id,team_id),first(asset_id ORDER BY priority,week DESC,asset_id,team_id) FROM biography_candidates WHERE position IS NOT NULL GROUP BY season,id;

-- statement
INSERT INTO nflverse_meta.biography_provenance SELECT season,id,'team_id',first(family ORDER BY priority,week DESC,asset_id,team_id),first(asset_id ORDER BY priority,week DESC,asset_id,team_id) FROM biography_candidates WHERE team_id IS NOT NULL GROUP BY season,id;

-- statement
INSERT INTO nflverse_meta.biography_provenance SELECT season,id,'jersey',first(family ORDER BY priority,week DESC,asset_id,team_id),first(asset_id ORDER BY priority,week DESC,asset_id,team_id) FROM biography_candidates WHERE jersey IS NOT NULL GROUP BY season,id;

-- statement
INSERT INTO nflverse_meta.biography_provenance SELECT season,id,'height_inches',first(family ORDER BY priority,week DESC,asset_id,team_id),first(asset_id ORDER BY priority,week DESC,asset_id,team_id) FROM biography_candidates WHERE height_inches IS NOT NULL GROUP BY season,id;

-- statement
INSERT INTO nflverse_meta.biography_provenance SELECT season,id,'weight',first(family ORDER BY priority,week DESC,asset_id,team_id),first(asset_id ORDER BY priority,week DESC,asset_id,team_id) FROM biography_candidates WHERE weight IS NOT NULL GROUP BY season,id;

-- statement
INSERT INTO nflverse_meta.biography_provenance SELECT season,id,'college',first(family ORDER BY priority,week DESC,asset_id,team_id),first(asset_id ORDER BY priority,week DESC,asset_id,team_id) FROM biography_candidates WHERE college IS NOT NULL GROUP BY season,id;

-- statement
INSERT INTO nflverse_meta.biography_provenance SELECT season,id,'headshot',first(family ORDER BY priority,week DESC,asset_id,team_id),first(asset_id ORDER BY priority,week DESC,asset_id,team_id) FROM biography_candidates WHERE headshot IS NOT NULL GROUP BY season,id;

-- statement
INSERT INTO nflverse_meta.biography_provenance SELECT season,id,'status',first(family ORDER BY priority,week DESC,asset_id,team_id),first(asset_id ORDER BY priority,week DESC,asset_id,team_id) FROM biography_candidates WHERE status IS NOT NULL GROUP BY season,id;

-- statement
INSERT INTO nflverse_meta.exclusions SELECT 'roster',season,coalesce(full_name,'NULL'),'missing_name_and_external_identity',count(*) FROM resolved_rosters WHERE id IS NULL GROUP BY ALL;

-- statement
INSERT INTO football_staging.game_players SELECT s.serving_game_id,s.season,stype(s.season_type),s.id,s.team_id,json_merge_patch(p.payload,json_object('team',s.team_id)),to_json(list_filter([CASE WHEN s.completions IS NOT NULL AND (coalesce(s.completions,0)<>0 OR coalesce(s.attempts,0)<>0 OR coalesce(s.passing_yards,0)<>0 OR coalesce(s.passing_tds,0)<>0 OR coalesce(s.passing_interceptions,0)<>0 OR coalesce(s.sacks_suffered,0)<>0 OR coalesce(s.sack_yards_lost,0)<>0) THEN json_object('category','passing','key','completions','label','completions','value',s.completions::DOUBLE,'displayValue',s.completions::VARCHAR) END,CASE WHEN s.attempts IS NOT NULL AND (coalesce(s.completions,0)<>0 OR coalesce(s.attempts,0)<>0 OR coalesce(s.passing_yards,0)<>0 OR coalesce(s.passing_tds,0)<>0 OR coalesce(s.passing_interceptions,0)<>0 OR coalesce(s.sacks_suffered,0)<>0 OR coalesce(s.sack_yards_lost,0)<>0) THEN json_object('category','passing','key','passingAttempts','label','passingAttempts','value',s.attempts::DOUBLE,'displayValue',s.attempts::VARCHAR) END,CASE WHEN s.passing_yards IS NOT NULL AND (coalesce(s.completions,0)<>0 OR coalesce(s.attempts,0)<>0 OR coalesce(s.passing_yards,0)<>0 OR coalesce(s.passing_tds,0)<>0 OR coalesce(s.passing_interceptions,0)<>0 OR coalesce(s.sacks_suffered,0)<>0 OR coalesce(s.sack_yards_lost,0)<>0) THEN json_object('category','passing','key','passingYards','label','passingYards','value',s.passing_yards::DOUBLE,'displayValue',s.passing_yards::VARCHAR) END,CASE WHEN s.passing_tds IS NOT NULL AND (coalesce(s.completions,0)<>0 OR coalesce(s.attempts,0)<>0 OR coalesce(s.passing_yards,0)<>0 OR coalesce(s.passing_tds,0)<>0 OR coalesce(s.passing_interceptions,0)<>0 OR coalesce(s.sacks_suffered,0)<>0 OR coalesce(s.sack_yards_lost,0)<>0) THEN json_object('category','passing','key','passingTouchdowns','label','passingTouchdowns','value',s.passing_tds::DOUBLE,'displayValue',s.passing_tds::VARCHAR) END,CASE WHEN s.passing_interceptions IS NOT NULL AND (coalesce(s.completions,0)<>0 OR coalesce(s.attempts,0)<>0 OR coalesce(s.passing_yards,0)<>0 OR coalesce(s.passing_tds,0)<>0 OR coalesce(s.passing_interceptions,0)<>0 OR coalesce(s.sacks_suffered,0)<>0 OR coalesce(s.sack_yards_lost,0)<>0) THEN json_object('category','passing','key','interceptions','label','interceptions','value',s.passing_interceptions::DOUBLE,'displayValue',s.passing_interceptions::VARCHAR) END,CASE WHEN s.sacks_suffered IS NOT NULL AND (coalesce(s.completions,0)<>0 OR coalesce(s.attempts,0)<>0 OR coalesce(s.passing_yards,0)<>0 OR coalesce(s.passing_tds,0)<>0 OR coalesce(s.passing_interceptions,0)<>0 OR coalesce(s.sacks_suffered,0)<>0 OR coalesce(s.sack_yards_lost,0)<>0) THEN json_object('category','passing','key','sacksTaken','label','sacksTaken','value',s.sacks_suffered::DOUBLE,'displayValue',s.sacks_suffered::VARCHAR) END,CASE WHEN s.sack_yards_lost IS NOT NULL AND (coalesce(s.completions,0)<>0 OR coalesce(s.attempts,0)<>0 OR coalesce(s.passing_yards,0)<>0 OR coalesce(s.passing_tds,0)<>0 OR coalesce(s.passing_interceptions,0)<>0 OR coalesce(s.sacks_suffered,0)<>0 OR coalesce(s.sack_yards_lost,0)<>0) THEN json_object('category','passing','key','sackYardsLost','label','sackYardsLost','value',s.sack_yards_lost::DOUBLE,'displayValue',s.sack_yards_lost::VARCHAR) END,CASE WHEN s.carries IS NOT NULL AND (coalesce(s.carries,0)<>0 OR coalesce(s.rushing_yards,0)<>0 OR coalesce(s.rushing_tds,0)<>0) THEN json_object('category','rushing','key','rushingAttempts','label','rushingAttempts','value',s.carries::DOUBLE,'displayValue',s.carries::VARCHAR) END,CASE WHEN s.rushing_yards IS NOT NULL AND (coalesce(s.carries,0)<>0 OR coalesce(s.rushing_yards,0)<>0 OR coalesce(s.rushing_tds,0)<>0) THEN json_object('category','rushing','key','rushingYards','label','rushingYards','value',s.rushing_yards::DOUBLE,'displayValue',s.rushing_yards::VARCHAR) END,CASE WHEN s.rushing_tds IS NOT NULL AND (coalesce(s.carries,0)<>0 OR coalesce(s.rushing_yards,0)<>0 OR coalesce(s.rushing_tds,0)<>0) THEN json_object('category','rushing','key','rushingTouchdowns','label','rushingTouchdowns','value',s.rushing_tds::DOUBLE,'displayValue',s.rushing_tds::VARCHAR) END,CASE WHEN s.receptions IS NOT NULL AND (coalesce(s.receptions,0)<>0 OR coalesce(s.targets,0)<>0 OR coalesce(s.receiving_yards,0)<>0 OR coalesce(s.receiving_tds,0)<>0) THEN json_object('category','receiving','key','receptions','label','receptions','value',s.receptions::DOUBLE,'displayValue',s.receptions::VARCHAR) END,CASE WHEN s.targets IS NOT NULL AND (coalesce(s.receptions,0)<>0 OR coalesce(s.targets,0)<>0 OR coalesce(s.receiving_yards,0)<>0 OR coalesce(s.receiving_tds,0)<>0) THEN json_object('category','receiving','key','receivingTargets','label','receivingTargets','value',s.targets::DOUBLE,'displayValue',s.targets::VARCHAR) END,CASE WHEN s.receiving_yards IS NOT NULL AND (coalesce(s.receptions,0)<>0 OR coalesce(s.targets,0)<>0 OR coalesce(s.receiving_yards,0)<>0 OR coalesce(s.receiving_tds,0)<>0) THEN json_object('category','receiving','key','receivingYards','label','receivingYards','value',s.receiving_yards::DOUBLE,'displayValue',s.receiving_yards::VARCHAR) END,CASE WHEN s.receiving_tds IS NOT NULL AND (coalesce(s.receptions,0)<>0 OR coalesce(s.targets,0)<>0 OR coalesce(s.receiving_yards,0)<>0 OR coalesce(s.receiving_tds,0)<>0) THEN json_object('category','receiving','key','receivingTouchdowns','label','receivingTouchdowns','value',s.receiving_tds::DOUBLE,'displayValue',s.receiving_tds::VARCHAR) END,CASE WHEN s.fumbles_total IS NOT NULL AND (coalesce(s.fumbles_total,0)<>0 OR coalesce(s.fumbles_lost_total,0)<>0) THEN json_object('category','fumbles','key','fumbles','label','fumbles','value',s.fumbles_total::DOUBLE,'displayValue',s.fumbles_total::VARCHAR) END,CASE WHEN s.fumbles_lost_total IS NOT NULL AND (coalesce(s.fumbles_total,0)<>0 OR coalesce(s.fumbles_lost_total,0)<>0) THEN json_object('category','fumbles','key','fumblesLost','label','fumblesLost','value',s.fumbles_lost_total::DOUBLE,'displayValue',s.fumbles_lost_total::VARCHAR) END,CASE WHEN s.def_tackles_solo IS NOT NULL AND (coalesce(s.def_tackles_solo,0)<>0 OR coalesce(s.def_tackles_for_loss,0)<>0 OR coalesce(s.def_sacks,0)<>0 OR coalesce(s.def_qb_hits,0)<>0 OR coalesce(s.def_interceptions,0)<>0 OR coalesce(s.def_interception_yards,0)<>0 OR coalesce(s.def_pass_defended,0)<>0 OR coalesce(s.def_tds,0)<>0) THEN json_object('category','defensive','key','soloTackles','label','soloTackles','value',s.def_tackles_solo::DOUBLE,'displayValue',s.def_tackles_solo::VARCHAR) END,CASE WHEN s.def_tackles_for_loss IS NOT NULL AND (coalesce(s.def_tackles_solo,0)<>0 OR coalesce(s.def_tackles_for_loss,0)<>0 OR coalesce(s.def_sacks,0)<>0 OR coalesce(s.def_qb_hits,0)<>0 OR coalesce(s.def_interceptions,0)<>0 OR coalesce(s.def_interception_yards,0)<>0 OR coalesce(s.def_pass_defended,0)<>0 OR coalesce(s.def_tds,0)<>0) THEN json_object('category','defensive','key','tacklesForLoss','label','tacklesForLoss','value',s.def_tackles_for_loss::DOUBLE,'displayValue',s.def_tackles_for_loss::VARCHAR) END,CASE WHEN s.def_sacks IS NOT NULL AND (coalesce(s.def_tackles_solo,0)<>0 OR coalesce(s.def_tackles_for_loss,0)<>0 OR coalesce(s.def_sacks,0)<>0 OR coalesce(s.def_qb_hits,0)<>0 OR coalesce(s.def_interceptions,0)<>0 OR coalesce(s.def_interception_yards,0)<>0 OR coalesce(s.def_pass_defended,0)<>0 OR coalesce(s.def_tds,0)<>0) THEN json_object('category','defensive','key','sacks','label','sacks','value',s.def_sacks::DOUBLE,'displayValue',s.def_sacks::VARCHAR) END,CASE WHEN s.def_qb_hits IS NOT NULL AND (coalesce(s.def_tackles_solo,0)<>0 OR coalesce(s.def_tackles_for_loss,0)<>0 OR coalesce(s.def_sacks,0)<>0 OR coalesce(s.def_qb_hits,0)<>0 OR coalesce(s.def_interceptions,0)<>0 OR coalesce(s.def_interception_yards,0)<>0 OR coalesce(s.def_pass_defended,0)<>0 OR coalesce(s.def_tds,0)<>0) THEN json_object('category','defensive','key','QBHits','label','QBHits','value',s.def_qb_hits::DOUBLE,'displayValue',s.def_qb_hits::VARCHAR) END,CASE WHEN s.def_interceptions IS NOT NULL AND (coalesce(s.def_tackles_solo,0)<>0 OR coalesce(s.def_tackles_for_loss,0)<>0 OR coalesce(s.def_sacks,0)<>0 OR coalesce(s.def_qb_hits,0)<>0 OR coalesce(s.def_interceptions,0)<>0 OR coalesce(s.def_interception_yards,0)<>0 OR coalesce(s.def_pass_defended,0)<>0 OR coalesce(s.def_tds,0)<>0) THEN json_object('category','defensive','key','defensiveInterceptions','label','defensiveInterceptions','value',s.def_interceptions::DOUBLE,'displayValue',s.def_interceptions::VARCHAR) END,CASE WHEN s.def_interception_yards IS NOT NULL AND (coalesce(s.def_tackles_solo,0)<>0 OR coalesce(s.def_tackles_for_loss,0)<>0 OR coalesce(s.def_sacks,0)<>0 OR coalesce(s.def_qb_hits,0)<>0 OR coalesce(s.def_interceptions,0)<>0 OR coalesce(s.def_interception_yards,0)<>0 OR coalesce(s.def_pass_defended,0)<>0 OR coalesce(s.def_tds,0)<>0) THEN json_object('category','defensive','key','interceptionYards','label','interceptionYards','value',s.def_interception_yards::DOUBLE,'displayValue',s.def_interception_yards::VARCHAR) END,CASE WHEN s.def_pass_defended IS NOT NULL AND (coalesce(s.def_tackles_solo,0)<>0 OR coalesce(s.def_tackles_for_loss,0)<>0 OR coalesce(s.def_sacks,0)<>0 OR coalesce(s.def_qb_hits,0)<>0 OR coalesce(s.def_interceptions,0)<>0 OR coalesce(s.def_interception_yards,0)<>0 OR coalesce(s.def_pass_defended,0)<>0 OR coalesce(s.def_tds,0)<>0) THEN json_object('category','defensive','key','passesDefended','label','passesDefended','value',s.def_pass_defended::DOUBLE,'displayValue',s.def_pass_defended::VARCHAR) END,CASE WHEN s.def_tds IS NOT NULL AND (coalesce(s.def_tackles_solo,0)<>0 OR coalesce(s.def_tackles_for_loss,0)<>0 OR coalesce(s.def_sacks,0)<>0 OR coalesce(s.def_qb_hits,0)<>0 OR coalesce(s.def_interceptions,0)<>0 OR coalesce(s.def_interception_yards,0)<>0 OR coalesce(s.def_pass_defended,0)<>0 OR coalesce(s.def_tds,0)<>0) THEN json_object('category','defensive','key','defensiveTouchdowns','label','defensiveTouchdowns','value',s.def_tds::DOUBLE,'displayValue',s.def_tds::VARCHAR) END,CASE WHEN s.fg_made IS NOT NULL AND (coalesce(s.fg_made,0)<>0 OR coalesce(s.fg_att,0)<>0 OR coalesce(s.pat_made,0)<>0 OR coalesce(s.pat_att,0)<>0) THEN json_object('category','kicking','key','fieldGoalsMade','label','fieldGoalsMade','value',s.fg_made::DOUBLE,'displayValue',s.fg_made::VARCHAR) END,CASE WHEN s.fg_att IS NOT NULL AND (coalesce(s.fg_made,0)<>0 OR coalesce(s.fg_att,0)<>0 OR coalesce(s.pat_made,0)<>0 OR coalesce(s.pat_att,0)<>0) THEN json_object('category','kicking','key','fieldGoalAttempts','label','fieldGoalAttempts','value',s.fg_att::DOUBLE,'displayValue',s.fg_att::VARCHAR) END,CASE WHEN s.pat_made IS NOT NULL AND (coalesce(s.fg_made,0)<>0 OR coalesce(s.fg_att,0)<>0 OR coalesce(s.pat_made,0)<>0 OR coalesce(s.pat_att,0)<>0) THEN json_object('category','kicking','key','extraPointsMade','label','extraPointsMade','value',s.pat_made::DOUBLE,'displayValue',s.pat_made::VARCHAR) END,CASE WHEN s.pat_att IS NOT NULL AND (coalesce(s.fg_made,0)<>0 OR coalesce(s.fg_att,0)<>0 OR coalesce(s.pat_made,0)<>0 OR coalesce(s.pat_att,0)<>0) THEN json_object('category','kicking','key','extraPointAttempts','label','extraPointAttempts','value',s.pat_att::DOUBLE,'displayValue',s.pat_att::VARCHAR) END,CASE WHEN s.pt_att IS NOT NULL AND (coalesce(s.pt_att,0)<>0 OR coalesce(s.pt_yards,0)<>0 OR coalesce(s.pt_inside_20,0)<>0) THEN json_object('category','punting','key','punts','label','punts','value',s.pt_att::DOUBLE,'displayValue',s.pt_att::VARCHAR) END,CASE WHEN s.pt_yards IS NOT NULL AND (coalesce(s.pt_att,0)<>0 OR coalesce(s.pt_yards,0)<>0 OR coalesce(s.pt_inside_20,0)<>0) THEN json_object('category','punting','key','puntYards','label','puntYards','value',s.pt_yards::DOUBLE,'displayValue',s.pt_yards::VARCHAR) END,CASE WHEN s.pt_inside_20 IS NOT NULL AND (coalesce(s.pt_att,0)<>0 OR coalesce(s.pt_yards,0)<>0 OR coalesce(s.pt_inside_20,0)<>0) THEN json_object('category','punting','key','puntsInside20','label','puntsInside20','value',s.pt_inside_20::DOUBLE,'displayValue',s.pt_inside_20::VARCHAR) END,CASE WHEN s.kickoff_returns IS NOT NULL AND (coalesce(s.kickoff_returns,0)<>0 OR coalesce(s.kickoff_return_yards,0)<>0 OR coalesce(s.punt_returns,0)<>0 OR coalesce(s.punt_return_yards,0)<>0) THEN json_object('category','returns','key','kickReturns','label','kickReturns','value',s.kickoff_returns::DOUBLE,'displayValue',s.kickoff_returns::VARCHAR) END,CASE WHEN s.kickoff_return_yards IS NOT NULL AND (coalesce(s.kickoff_returns,0)<>0 OR coalesce(s.kickoff_return_yards,0)<>0 OR coalesce(s.punt_returns,0)<>0 OR coalesce(s.punt_return_yards,0)<>0) THEN json_object('category','returns','key','kickReturnYards','label','kickReturnYards','value',s.kickoff_return_yards::DOUBLE,'displayValue',s.kickoff_return_yards::VARCHAR) END,CASE WHEN s.punt_returns IS NOT NULL AND (coalesce(s.kickoff_returns,0)<>0 OR coalesce(s.kickoff_return_yards,0)<>0 OR coalesce(s.punt_returns,0)<>0 OR coalesce(s.punt_return_yards,0)<>0) THEN json_object('category','returns','key','puntReturns','label','puntReturns','value',s.punt_returns::DOUBLE,'displayValue',s.punt_returns::VARCHAR) END,CASE WHEN s.punt_return_yards IS NOT NULL AND (coalesce(s.kickoff_returns,0)<>0 OR coalesce(s.kickoff_return_yards,0)<>0 OR coalesce(s.punt_returns,0)<>0 OR coalesce(s.punt_return_yards,0)<>0) THEN json_object('category','returns','key','puntReturnYards','label','puntReturnYards','value',s.punt_return_yards::DOUBLE,'displayValue',s.punt_return_yards::VARCHAR) END], x -> x IS NOT NULL)) FROM player_games s JOIN football_staging.players p ON p.id=s.id AND p.season=s.season WHERE s.serving_game_id IS NOT NULL AND s.team_id IS NOT NULL;

-- statement
INSERT INTO football_staging.game_teams SELECT g.id,s.season,stype(s.season_type),teamid(s.team),to_json(list_filter([CASE WHEN s.completions IS NOT NULL AND TRUE THEN json_object('category','team','key','completions','label','completions','value',s.completions::DOUBLE,'displayValue',s.completions::VARCHAR) END,CASE WHEN s.attempts IS NOT NULL AND TRUE THEN json_object('category','team','key','passingAttempts','label','passingAttempts','value',s.attempts::DOUBLE,'displayValue',s.attempts::VARCHAR) END,CASE WHEN s.passing_yards IS NOT NULL AND TRUE THEN json_object('category','team','key','passingYards','label','passingYards','value',s.passing_yards::DOUBLE,'displayValue',s.passing_yards::VARCHAR) END,CASE WHEN s.passing_tds IS NOT NULL AND TRUE THEN json_object('category','team','key','passingTouchdowns','label','passingTouchdowns','value',s.passing_tds::DOUBLE,'displayValue',s.passing_tds::VARCHAR) END,CASE WHEN s.passing_interceptions IS NOT NULL AND TRUE THEN json_object('category','team','key','interceptions','label','interceptions','value',s.passing_interceptions::DOUBLE,'displayValue',s.passing_interceptions::VARCHAR) END,CASE WHEN s.sacks_suffered IS NOT NULL AND TRUE THEN json_object('category','team','key','sacksTaken','label','sacksTaken','value',s.sacks_suffered::DOUBLE,'displayValue',s.sacks_suffered::VARCHAR) END,CASE WHEN s.sack_yards_lost IS NOT NULL AND TRUE THEN json_object('category','team','key','sackYardsLost','label','sackYardsLost','value',s.sack_yards_lost::DOUBLE,'displayValue',s.sack_yards_lost::VARCHAR) END,CASE WHEN s.carries IS NOT NULL AND TRUE THEN json_object('category','team','key','rushingAttempts','label','rushingAttempts','value',s.carries::DOUBLE,'displayValue',s.carries::VARCHAR) END,CASE WHEN s.rushing_yards IS NOT NULL AND TRUE THEN json_object('category','team','key','rushingYards','label','rushingYards','value',s.rushing_yards::DOUBLE,'displayValue',s.rushing_yards::VARCHAR) END,CASE WHEN s.rushing_tds IS NOT NULL AND TRUE THEN json_object('category','team','key','rushingTouchdowns','label','rushingTouchdowns','value',s.rushing_tds::DOUBLE,'displayValue',s.rushing_tds::VARCHAR) END,CASE WHEN s.receptions IS NOT NULL AND TRUE THEN json_object('category','team','key','receptions','label','receptions','value',s.receptions::DOUBLE,'displayValue',s.receptions::VARCHAR) END,CASE WHEN s.targets IS NOT NULL AND TRUE THEN json_object('category','team','key','receivingTargets','label','receivingTargets','value',s.targets::DOUBLE,'displayValue',s.targets::VARCHAR) END,CASE WHEN s.receiving_yards IS NOT NULL AND TRUE THEN json_object('category','team','key','receivingYards','label','receivingYards','value',s.receiving_yards::DOUBLE,'displayValue',s.receiving_yards::VARCHAR) END,CASE WHEN s.receiving_tds IS NOT NULL AND TRUE THEN json_object('category','team','key','receivingTouchdowns','label','receivingTouchdowns','value',s.receiving_tds::DOUBLE,'displayValue',s.receiving_tds::VARCHAR) END,CASE WHEN s.fumbles_total IS NOT NULL AND TRUE THEN json_object('category','team','key','fumbles','label','fumbles','value',s.fumbles_total::DOUBLE,'displayValue',s.fumbles_total::VARCHAR) END,CASE WHEN s.fumbles_lost_total IS NOT NULL AND TRUE THEN json_object('category','team','key','fumblesLost','label','fumblesLost','value',s.fumbles_lost_total::DOUBLE,'displayValue',s.fumbles_lost_total::VARCHAR) END,CASE WHEN s.def_tackles_solo IS NOT NULL AND TRUE THEN json_object('category','team','key','soloTackles','label','soloTackles','value',s.def_tackles_solo::DOUBLE,'displayValue',s.def_tackles_solo::VARCHAR) END,CASE WHEN s.def_tackles_for_loss IS NOT NULL AND TRUE THEN json_object('category','team','key','tacklesForLoss','label','tacklesForLoss','value',s.def_tackles_for_loss::DOUBLE,'displayValue',s.def_tackles_for_loss::VARCHAR) END,CASE WHEN s.def_sacks IS NOT NULL AND TRUE THEN json_object('category','team','key','sacks','label','sacks','value',s.def_sacks::DOUBLE,'displayValue',s.def_sacks::VARCHAR) END,CASE WHEN s.def_qb_hits IS NOT NULL AND TRUE THEN json_object('category','team','key','QBHits','label','QBHits','value',s.def_qb_hits::DOUBLE,'displayValue',s.def_qb_hits::VARCHAR) END,CASE WHEN s.def_interceptions IS NOT NULL AND TRUE THEN json_object('category','team','key','defensiveInterceptions','label','defensiveInterceptions','value',s.def_interceptions::DOUBLE,'displayValue',s.def_interceptions::VARCHAR) END,CASE WHEN s.def_interception_yards IS NOT NULL AND TRUE THEN json_object('category','team','key','interceptionYards','label','interceptionYards','value',s.def_interception_yards::DOUBLE,'displayValue',s.def_interception_yards::VARCHAR) END,CASE WHEN s.def_pass_defended IS NOT NULL AND TRUE THEN json_object('category','team','key','passesDefended','label','passesDefended','value',s.def_pass_defended::DOUBLE,'displayValue',s.def_pass_defended::VARCHAR) END,CASE WHEN s.def_tds IS NOT NULL AND TRUE THEN json_object('category','team','key','defensiveTouchdowns','label','defensiveTouchdowns','value',s.def_tds::DOUBLE,'displayValue',s.def_tds::VARCHAR) END,CASE WHEN s.fg_made IS NOT NULL AND TRUE THEN json_object('category','team','key','fieldGoalsMade','label','fieldGoalsMade','value',s.fg_made::DOUBLE,'displayValue',s.fg_made::VARCHAR) END,CASE WHEN s.fg_att IS NOT NULL AND TRUE THEN json_object('category','team','key','fieldGoalAttempts','label','fieldGoalAttempts','value',s.fg_att::DOUBLE,'displayValue',s.fg_att::VARCHAR) END,CASE WHEN s.pat_made IS NOT NULL AND TRUE THEN json_object('category','team','key','extraPointsMade','label','extraPointsMade','value',s.pat_made::DOUBLE,'displayValue',s.pat_made::VARCHAR) END,CASE WHEN s.pat_att IS NOT NULL AND TRUE THEN json_object('category','team','key','extraPointAttempts','label','extraPointAttempts','value',s.pat_att::DOUBLE,'displayValue',s.pat_att::VARCHAR) END,CASE WHEN s.pt_att IS NOT NULL AND TRUE THEN json_object('category','team','key','punts','label','punts','value',s.pt_att::DOUBLE,'displayValue',s.pt_att::VARCHAR) END,CASE WHEN s.pt_yards IS NOT NULL AND TRUE THEN json_object('category','team','key','puntYards','label','puntYards','value',s.pt_yards::DOUBLE,'displayValue',s.pt_yards::VARCHAR) END,CASE WHEN s.pt_inside_20 IS NOT NULL AND TRUE THEN json_object('category','team','key','puntsInside20','label','puntsInside20','value',s.pt_inside_20::DOUBLE,'displayValue',s.pt_inside_20::VARCHAR) END,CASE WHEN s.kickoff_returns IS NOT NULL AND TRUE THEN json_object('category','team','key','kickReturns','label','kickReturns','value',s.kickoff_returns::DOUBLE,'displayValue',s.kickoff_returns::VARCHAR) END,CASE WHEN s.kickoff_return_yards IS NOT NULL AND TRUE THEN json_object('category','team','key','kickReturnYards','label','kickReturnYards','value',s.kickoff_return_yards::DOUBLE,'displayValue',s.kickoff_return_yards::VARCHAR) END,CASE WHEN s.punt_returns IS NOT NULL AND TRUE THEN json_object('category','team','key','puntReturns','label','puntReturns','value',s.punt_returns::DOUBLE,'displayValue',s.punt_returns::VARCHAR) END,CASE WHEN s.punt_return_yards IS NOT NULL AND TRUE THEN json_object('category','team','key','puntReturnYards','label','puntReturnYards','value',s.punt_return_yards::DOUBLE,'displayValue',s.punt_return_yards::VARCHAR) END], x -> x IS NOT NULL)) FROM stats_team s JOIN games g ON g.game_id=s.game_id WHERE teamid(s.team) IS NOT NULL;

-- statement
INSERT INTO nflverse_meta.exclusions SELECT 'team_game',s.season,s.game_id||':'||s.team,'no_serving_schedule_or_team',1 FROM stats_team s LEFT JOIN games g ON g.game_id=s.game_id WHERE g.id IS NULL OR teamid(s.team) IS NULL;

-- statement
CREATE TEMP TABLE matched_snaps AS SELECT s.*,canonical(NULL,NULL,pfr_player_id) player_id,teamid(team) team_id FROM snap_counts s WHERE game_type IN ('REG','POST','WC','DIV','CON','SB');

-- statement
-- check: source_contract_151
SELECT count(*) FROM (SELECT game_id,player_id,team_id FROM matched_snaps WHERE player_id IS NOT NULL GROUP BY ALL HAVING count(*)>1);

-- statement
CREATE TEMP TABLE snap_metrics AS SELECT s.game_id,s.season,stype(s.game_type) season_type,s.player_id,s.team_id,s._asset_id,to_json(list_filter([CASE WHEN offense_snaps IS NOT NULL THEN json_object('category','snaps','key','offenseSnaps','label','Offensive snaps','value',offense_snaps,'displayValue',offense_snaps::BIGINT::VARCHAR) END,CASE WHEN defense_snaps IS NOT NULL THEN json_object('category','snaps','key','defenseSnaps','label','Defensive snaps','value',defense_snaps,'displayValue',defense_snaps::BIGINT::VARCHAR) END,CASE WHEN st_snaps IS NOT NULL THEN json_object('category','snaps','key','specialTeamsSnaps','label','Special teams snaps','value',st_snaps,'displayValue',st_snaps::BIGINT::VARCHAR) END],x->x IS NOT NULL)) metrics FROM matched_snaps s JOIN games g ON g.id=s.game_id JOIN football_staging.players p ON p.id=s.player_id AND p.season=s.season WHERE s.team_id IN (g.home_id,g.away_id) AND (coalesce(offense_snaps,0)>0 OR coalesce(defense_snaps,0)>0 OR coalesce(st_snaps,0)>0);

-- statement
CREATE TABLE nflverse_meta.game_player_inputs AS SELECT game_id,player_id,team_id,'weekly_stats' source_kind FROM football_staging.game_players;

-- statement
INSERT INTO nflverse_meta.game_player_inputs SELECT s.game_id,s.player_id,s.team_id,'snap_counts' FROM snap_metrics s WHERE NOT EXISTS(SELECT 1 FROM football_staging.game_players p WHERE p.game_id=s.game_id AND p.player_id=s.player_id AND p.team_id=s.team_id);

-- statement
UPDATE football_staging.game_players p SET metrics=to_json(list_concat(p.metrics::JSON[],s.metrics::JSON[])) FROM snap_metrics s WHERE p.game_id=s.game_id AND p.player_id=s.player_id AND p.team_id=s.team_id;

-- statement
INSERT INTO football_staging.game_players SELECT s.game_id,s.season,s.season_type,s.player_id,s.team_id,json_merge_patch(p.payload,json_object('team',s.team_id)),s.metrics FROM snap_metrics s JOIN football_staging.players p ON p.id=s.player_id AND p.season=s.season WHERE NOT EXISTS(SELECT 1 FROM football_staging.game_players g WHERE g.game_id=s.game_id AND g.player_id=s.player_id AND g.team_id=s.team_id);

-- statement
-- check: pbp_play_grain
SELECT count(*) FROM (SELECT game_id,play_id FROM pbp GROUP BY ALL HAVING count(*)>1);

-- statement
CREATE TEMP TABLE plays AS SELECT p.game_id,p.play_id,p."desc" AS text,try_cast(p.qtr AS INTEGER) AS period,p.time AS clock,coalesce(p.touchdown=1 OR p.field_goal_result='made' OR p.extra_point_result='good' OR p.two_point_conv_result='success' OR p.safety=1 OR p.defensive_two_point_conv=1 OR p.defensive_extra_point_conv=1,false) AS scoring_play,row_number() OVER(PARTITION BY p.game_id ORDER BY p.play_id) AS rn FROM pbp p JOIN games g ON p.game_id=g.game_id WHERE p.play_id IS NOT NULL AND coalesce(p.play_deleted,0)<>1;

-- statement
CREATE TABLE nflverse_meta.play_coverage AS SELECT g.id AS game_id,g.game_id AS nflverse_game_id,g.season,count(p.play_id) AS source_plays,least(count(p.play_id),1000) AS served_plays,count(p.play_id)>1000 AS capped FROM games g LEFT JOIN plays p ON p.game_id=g.game_id GROUP BY ALL;

-- statement
INSERT INTO nflverse_meta.exclusions SELECT 'play_cap',season,nflverse_game_id,'bounded_first_1000_chronological_plays',source_plays-served_plays FROM nflverse_meta.play_coverage WHERE capped;

-- statement
CREATE TEMP TABLE sources AS WITH inputs AS (SELECT g.season,a.asset_id FROM (SELECT DISTINCT season FROM games) g JOIN nflverse_meta.assets a ON a.repository='nflverse-data' JOIN nflverse_meta.serving_inputs i ON i.variant=a.variant WHERE a.family IN ('players','teams','schedules') OR json_contains(a.record->'seasons',to_json(g.season)) UNION SELECT season,asset_id FROM nflverse_meta.biography_provenance UNION SELECT season,_asset_id FROM snap_metrics) SELECT i.season,to_json(list(DISTINCT json_object('name','nflverse '||a.family,'url',a.source_url,'retrievedAt',a.retrieved_at::VARCHAR,'rows',a.rows,'license','CC-BY-4.0; attribution: nflverse and original sources in retained release metadata. Images retain third-party rights.'))) payload FROM inputs i JOIN nflverse_meta.assets a USING(asset_id) GROUP BY i.season;
