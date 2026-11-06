-- NFLverse serving model. Executed in order by model.ts.
UPDATE football_analytics.players SET payload=json_object('id',payload->'id','name',payload->'name','position',payload->'position','team',payload->'team','jersey',payload->'jersey','height',payload->'height','weight',payload->'weight','college',payload->'college','headshot',payload->'headshot','status',payload->'status','season',payload->'season','games',payload->'games','passingYards',payload->'passingYards','passingTds',payload->'passingTds','interceptions',payload->'interceptions','rushingYards',payload->'rushingYards','rushingTds',payload->'rushingTds','receivingYards',payload->'receivingYards','receivingTds',payload->'receivingTds','receptions',payload->'receptions','targets',payload->'targets','fantasyPoints',payload->'fantasyPoints','rating',payload->'rating');

-- statement
INSERT INTO football_staging.coverage WITH counts AS (SELECT s.season,s.season_type,count(*) AS expected,count(g.id) AS imported,count(*) FILTER(WHERE g.has_boxscore) AS boxes,count(*) FILTER(WHERE g.has_plays) AS plays FROM schedule s LEFT JOIN football_staging.games g ON g.id=s.id GROUP BY 1,2), scope AS (SELECT DISTINCT season,t AS season_type FROM football_staging.players CROSS JOIN unnest([1,2,3]) u(t)) SELECT s.season,s.season_type,CASE WHEN c.expected IS NULL THEN 'unavailable' WHEN c.imported=c.expected AND c.boxes=c.expected AND c.plays=c.expected THEN 'complete' ELSE 'partial' END,c.expected,coalesce(c.imported,0),coalesce(c.boxes,0),coalesce(c.plays,0),current_timestamp FROM scope s LEFT JOIN counts c USING(season,season_type);

-- statement
INSERT INTO football_staging.capabilities SELECT season,id,'player_stats',CASE WHEN has_boxscore THEN 'available' ELSE 'unavailable' END,observed_at FROM football_staging.games UNION ALL SELECT season,id,'plays',CASE WHEN has_plays THEN 'available' ELSE 'unavailable' END,observed_at FROM football_staging.games;

-- statement
INSERT INTO football_staging.validations SELECT '{{publication}}',coalesce(season,0),'NFLVERSE_EXCLUSION','warning',coalesce(entity_id,''),kind||': '||reason||' ('||rows::VARCHAR||' rows)' FROM nflverse_meta.exclusions;

-- statement
INSERT INTO football_staging.validations SELECT '{{publication}}',g.season,'SCORE_DISAGREEMENT','warning',g.id,'PBP final score differs from schedule; schedule retained' FROM games g JOIN (SELECT game_id,max(home_score) AS hs,max(away_score) AS aws FROM pbp GROUP BY game_id) p USING(game_id) WHERE (g.home_score IS NOT NULL AND p.hs IS NOT NULL AND g.home_score<>p.hs) OR (g.away_score IS NOT NULL AND p.aws IS NOT NULL AND g.away_score<>p.aws);

-- statement
INSERT INTO football_raw.documents SELECT '{{publication}}',source_url,retrieved_at,sha256(record::VARCHAR),200,record FROM nflverse_meta.assets;

-- statement
INSERT INTO football_raw.runs SELECT '{{publication}}',min(retrieved_at),current_timestamp,count(*),(SELECT count(*) FROM football_staging.games) FROM nflverse_meta.assets;

-- statement
COMMENT ON TABLE football_raw.documents IS 'Private NFLverse manifest observations, NOT ESPN HTTP payloads. Exact hashes/licenses retained in each record and nflverse_meta.';

-- statement
COMMENT ON TABLE football_staging.coverage IS 'NFLverse schedule, weekly-stat and PBP coverage; complete means all published scheduled games have boxes/plays, not final season completeness or complete athlete identity coverage.';

-- statement
COMMENT ON TABLE football_analytics.player_metrics IS 'Observed additive canonical NFLverse WEEK stats only, by season/type/GSIS athlete/category/key. Missing identities excluded and audited; not complete careers.';

-- statement
COMMENT ON TABLE football_analytics.team_boxscore_metrics IS 'Canonical NFLverse WEEK team totals only; no overlapping summary variants. Additive fields only.';

-- statement
CREATE TEMP TABLE enrichment_observations(player_id VARCHAR,season INTEGER,category VARCHAR,key VARCHAR,label VARCHAR,value DOUBLE,asset_id VARCHAR,priority INTEGER);

-- statement
CREATE TABLE nflverse_meta.metric_definitions(category VARCHAR,key VARCHAR,label VARCHAR,source_column VARCHAR,unit_transform VARCHAR,aggregation VARCHAR);

-- statement
CREATE TABLE nflverse_meta.enrichment_ambiguities(family VARCHAR,season INTEGER,player_id VARCHAR,rows BIGINT,reason VARCHAR);

-- statement
CREATE TEMP VIEW selected_ngs_passing AS SELECT * FROM ngs_passing WHERE week=0 AND season_type='REG' QUALIFY count(*) OVER(PARTITION BY season,player_gsis_id)=1;

-- statement
INSERT INTO nflverse_meta.enrichment_ambiguities SELECT 'ngs_passing',season,player_gsis_id,count(*),'multiple season aggregate rows; rate not averaged' FROM ngs_passing WHERE week=0 AND season_type='REG' GROUP BY season,player_gsis_id HAVING count(*)>1;

-- statement
INSERT INTO nflverse_meta.metric_definitions VALUES ('ngs_passing','ngs_passing_avg_time_to_throw','NGS · Time to throw (seconds)','avg_time_to_throw','source units','published REG season observation; never summed');

-- statement
INSERT INTO enrichment_observations SELECT playerid(player_gsis_id),season,'ngs_passing','ngs_passing_avg_time_to_throw','NGS · Time to throw (seconds)',try_cast("avg_time_to_throw" AS DOUBLE)*1,_asset_id,0 FROM selected_ngs_passing WHERE (TRUE) AND "avg_time_to_throw" IS NOT NULL AND playerid(player_gsis_id) IS NOT NULL;

-- statement
INSERT INTO nflverse_meta.metric_definitions VALUES ('ngs_passing','ngs_passing_avg_completed_air_yards','NGS · Completed air yards per pass','avg_completed_air_yards','source units','published REG season observation; never summed');

-- statement
INSERT INTO enrichment_observations SELECT playerid(player_gsis_id),season,'ngs_passing','ngs_passing_avg_completed_air_yards','NGS · Completed air yards per pass',try_cast("avg_completed_air_yards" AS DOUBLE)*1,_asset_id,0 FROM selected_ngs_passing WHERE (TRUE) AND "avg_completed_air_yards" IS NOT NULL AND playerid(player_gsis_id) IS NOT NULL;

-- statement
INSERT INTO nflverse_meta.metric_definitions VALUES ('ngs_passing','ngs_passing_avg_intended_air_yards','NGS · Intended air yards per pass','avg_intended_air_yards','source units','published REG season observation; never summed');

-- statement
INSERT INTO enrichment_observations SELECT playerid(player_gsis_id),season,'ngs_passing','ngs_passing_avg_intended_air_yards','NGS · Intended air yards per pass',try_cast("avg_intended_air_yards" AS DOUBLE)*1,_asset_id,0 FROM selected_ngs_passing WHERE (TRUE) AND "avg_intended_air_yards" IS NOT NULL AND playerid(player_gsis_id) IS NOT NULL;

-- statement
INSERT INTO nflverse_meta.metric_definitions VALUES ('ngs_passing','ngs_passing_aggressiveness','NGS · Aggressive throw percentage','aggressiveness','source units','published REG season observation; never summed');

-- statement
INSERT INTO enrichment_observations SELECT playerid(player_gsis_id),season,'ngs_passing','ngs_passing_aggressiveness','NGS · Aggressive throw percentage',try_cast("aggressiveness" AS DOUBLE)*1,_asset_id,0 FROM selected_ngs_passing WHERE (TRUE) AND "aggressiveness" IS NOT NULL AND playerid(player_gsis_id) IS NOT NULL;

-- statement
INSERT INTO nflverse_meta.metric_definitions VALUES ('ngs_passing','ngs_passing_completion_percentage_above_expectation','NGS · Completion percentage above expectation','completion_percentage_above_expectation','source units','published REG season observation; never summed');

-- statement
INSERT INTO enrichment_observations SELECT playerid(player_gsis_id),season,'ngs_passing','ngs_passing_completion_percentage_above_expectation','NGS · Completion percentage above expectation',try_cast("completion_percentage_above_expectation" AS DOUBLE)*1,_asset_id,0 FROM selected_ngs_passing WHERE (TRUE) AND "completion_percentage_above_expectation" IS NOT NULL AND playerid(player_gsis_id) IS NOT NULL;

-- statement
INSERT INTO nflverse_meta.metric_definitions VALUES ('ngs_passing','ngs_passing_expected_completion_percentage','NGS · Expected completion percentage','expected_completion_percentage','source units','published REG season observation; never summed');

-- statement
INSERT INTO enrichment_observations SELECT playerid(player_gsis_id),season,'ngs_passing','ngs_passing_expected_completion_percentage','NGS · Expected completion percentage',try_cast("expected_completion_percentage" AS DOUBLE)*1,_asset_id,0 FROM selected_ngs_passing WHERE (TRUE) AND "expected_completion_percentage" IS NOT NULL AND playerid(player_gsis_id) IS NOT NULL;

-- statement
INSERT INTO nflverse_meta.metric_definitions VALUES ('ngs_passing','ngs_passing_max_air_distance','NGS · Longest pass air distance (yards)','max_air_distance','source units','published REG season observation; never summed');

-- statement
INSERT INTO enrichment_observations SELECT playerid(player_gsis_id),season,'ngs_passing','ngs_passing_max_air_distance','NGS · Longest pass air distance (yards)',try_cast("max_air_distance" AS DOUBLE)*1,_asset_id,0 FROM selected_ngs_passing WHERE (TRUE) AND "max_air_distance" IS NOT NULL AND playerid(player_gsis_id) IS NOT NULL;

-- statement
INSERT INTO nflverse_meta.metric_definitions VALUES ('ngs_passing','ngs_passing_max_completed_air_distance','NGS · Longest completed pass air distance (yards)','max_completed_air_distance','source units','published REG season observation; never summed');

-- statement
INSERT INTO enrichment_observations SELECT playerid(player_gsis_id),season,'ngs_passing','ngs_passing_max_completed_air_distance','NGS · Longest completed pass air distance (yards)',try_cast("max_completed_air_distance" AS DOUBLE)*1,_asset_id,0 FROM selected_ngs_passing WHERE (TRUE) AND "max_completed_air_distance" IS NOT NULL AND playerid(player_gsis_id) IS NOT NULL;

-- statement
CREATE TEMP VIEW selected_ngs_receiving AS SELECT * FROM ngs_receiving WHERE week=0 AND season_type='REG' QUALIFY count(*) OVER(PARTITION BY season,player_gsis_id)=1;

-- statement
INSERT INTO nflverse_meta.enrichment_ambiguities SELECT 'ngs_receiving',season,player_gsis_id,count(*),'multiple season aggregate rows; rate not averaged' FROM ngs_receiving WHERE week=0 AND season_type='REG' GROUP BY season,player_gsis_id HAVING count(*)>1;

-- statement
INSERT INTO nflverse_meta.metric_definitions VALUES ('ngs_receiving','ngs_receiving_avg_cushion','NGS · Cushion (yards)','avg_cushion','source units','published REG season observation; never summed');

-- statement
INSERT INTO enrichment_observations SELECT playerid(player_gsis_id),season,'ngs_receiving','ngs_receiving_avg_cushion','NGS · Cushion (yards)',try_cast("avg_cushion" AS DOUBLE)*1,_asset_id,0 FROM selected_ngs_receiving WHERE (TRUE) AND "avg_cushion" IS NOT NULL AND playerid(player_gsis_id) IS NOT NULL;

-- statement
INSERT INTO nflverse_meta.metric_definitions VALUES ('ngs_receiving','ngs_receiving_avg_separation','NGS · Separation (yards)','avg_separation','source units','published REG season observation; never summed');

-- statement
INSERT INTO enrichment_observations SELECT playerid(player_gsis_id),season,'ngs_receiving','ngs_receiving_avg_separation','NGS · Separation (yards)',try_cast("avg_separation" AS DOUBLE)*1,_asset_id,0 FROM selected_ngs_receiving WHERE (TRUE) AND "avg_separation" IS NOT NULL AND playerid(player_gsis_id) IS NOT NULL;

-- statement
INSERT INTO nflverse_meta.metric_definitions VALUES ('ngs_receiving','ngs_receiving_avg_yac','NGS · Yards after catch per reception','avg_yac','source units','published REG season observation; never summed');

-- statement
INSERT INTO enrichment_observations SELECT playerid(player_gsis_id),season,'ngs_receiving','ngs_receiving_avg_yac','NGS · Yards after catch per reception',try_cast("avg_yac" AS DOUBLE)*1,_asset_id,0 FROM selected_ngs_receiving WHERE (TRUE) AND "avg_yac" IS NOT NULL AND playerid(player_gsis_id) IS NOT NULL;

-- statement
INSERT INTO nflverse_meta.metric_definitions VALUES ('ngs_receiving','ngs_receiving_avg_expected_yac','NGS · Expected YAC per reception','avg_expected_yac','source units','published REG season observation; never summed');

-- statement
INSERT INTO enrichment_observations SELECT playerid(player_gsis_id),season,'ngs_receiving','ngs_receiving_avg_expected_yac','NGS · Expected YAC per reception',try_cast("avg_expected_yac" AS DOUBLE)*1,_asset_id,0 FROM selected_ngs_receiving WHERE (TRUE) AND "avg_expected_yac" IS NOT NULL AND playerid(player_gsis_id) IS NOT NULL;

-- statement
INSERT INTO nflverse_meta.metric_definitions VALUES ('ngs_receiving','ngs_receiving_avg_yac_above_expectation','NGS · YAC above expectation per reception','avg_yac_above_expectation','source units','published REG season observation; never summed');

-- statement
INSERT INTO enrichment_observations SELECT playerid(player_gsis_id),season,'ngs_receiving','ngs_receiving_avg_yac_above_expectation','NGS · YAC above expectation per reception',try_cast("avg_yac_above_expectation" AS DOUBLE)*1,_asset_id,0 FROM selected_ngs_receiving WHERE (TRUE) AND "avg_yac_above_expectation" IS NOT NULL AND playerid(player_gsis_id) IS NOT NULL;

-- statement
INSERT INTO nflverse_meta.metric_definitions VALUES ('ngs_receiving','ngs_receiving_catch_percentage','NGS · Catch percentage','catch_percentage','source units','published REG season observation; never summed');

-- statement
INSERT INTO enrichment_observations SELECT playerid(player_gsis_id),season,'ngs_receiving','ngs_receiving_catch_percentage','NGS · Catch percentage',try_cast("catch_percentage" AS DOUBLE)*1,_asset_id,0 FROM selected_ngs_receiving WHERE (TRUE) AND "catch_percentage" IS NOT NULL AND playerid(player_gsis_id) IS NOT NULL;

-- statement
CREATE TEMP VIEW selected_ngs_rushing AS SELECT * FROM ngs_rushing WHERE week=0 AND season_type='REG' QUALIFY count(*) OVER(PARTITION BY season,player_gsis_id)=1;

-- statement
INSERT INTO nflverse_meta.enrichment_ambiguities SELECT 'ngs_rushing',season,player_gsis_id,count(*),'multiple season aggregate rows; rate not averaged' FROM ngs_rushing WHERE week=0 AND season_type='REG' GROUP BY season,player_gsis_id HAVING count(*)>1;

-- statement
INSERT INTO nflverse_meta.metric_definitions VALUES ('ngs_rushing','ngs_rushing_efficiency','NGS · Rushing efficiency','efficiency','source units','published REG season observation; never summed');

-- statement
INSERT INTO enrichment_observations SELECT playerid(player_gsis_id),season,'ngs_rushing','ngs_rushing_efficiency','NGS · Rushing efficiency',try_cast("efficiency" AS DOUBLE)*1,_asset_id,0 FROM selected_ngs_rushing WHERE (TRUE) AND "efficiency" IS NOT NULL AND playerid(player_gsis_id) IS NOT NULL;

-- statement
INSERT INTO nflverse_meta.metric_definitions VALUES ('ngs_rushing','ngs_rushing_percent_attempts_gte_eight_defenders','NGS · Rushes facing eight defenders (%)','percent_attempts_gte_eight_defenders','source units','published REG season observation; never summed');

-- statement
INSERT INTO enrichment_observations SELECT playerid(player_gsis_id),season,'ngs_rushing','ngs_rushing_percent_attempts_gte_eight_defenders','NGS · Rushes facing eight defenders (%)',try_cast("percent_attempts_gte_eight_defenders" AS DOUBLE)*1,_asset_id,0 FROM selected_ngs_rushing WHERE (TRUE) AND "percent_attempts_gte_eight_defenders" IS NOT NULL AND playerid(player_gsis_id) IS NOT NULL;

-- statement
INSERT INTO nflverse_meta.metric_definitions VALUES ('ngs_rushing','ngs_rushing_avg_time_to_los','NGS · Time to line of scrimmage (seconds)','avg_time_to_los','source units','published REG season observation; never summed');

-- statement
INSERT INTO enrichment_observations SELECT playerid(player_gsis_id),season,'ngs_rushing','ngs_rushing_avg_time_to_los','NGS · Time to line of scrimmage (seconds)',try_cast("avg_time_to_los" AS DOUBLE)*1,_asset_id,0 FROM selected_ngs_rushing WHERE (TRUE) AND "avg_time_to_los" IS NOT NULL AND playerid(player_gsis_id) IS NOT NULL;

-- statement
INSERT INTO nflverse_meta.metric_definitions VALUES ('ngs_rushing','ngs_rushing_expected_rush_yards','NGS · Expected rushing yards','expected_rush_yards','source units','published REG season observation; never summed');

-- statement
INSERT INTO enrichment_observations SELECT playerid(player_gsis_id),season,'ngs_rushing','ngs_rushing_expected_rush_yards','NGS · Expected rushing yards',try_cast("expected_rush_yards" AS DOUBLE)*1,_asset_id,0 FROM selected_ngs_rushing WHERE (TRUE) AND "expected_rush_yards" IS NOT NULL AND playerid(player_gsis_id) IS NOT NULL;

-- statement
INSERT INTO nflverse_meta.metric_definitions VALUES ('ngs_rushing','ngs_rushing_rush_yards_over_expected','NGS · Rushing yards above expectation','rush_yards_over_expected','source units','published REG season observation; never summed');

-- statement
INSERT INTO enrichment_observations SELECT playerid(player_gsis_id),season,'ngs_rushing','ngs_rushing_rush_yards_over_expected','NGS · Rushing yards above expectation',try_cast("rush_yards_over_expected" AS DOUBLE)*1,_asset_id,0 FROM selected_ngs_rushing WHERE (TRUE) AND "rush_yards_over_expected" IS NOT NULL AND playerid(player_gsis_id) IS NOT NULL;

-- statement
INSERT INTO nflverse_meta.metric_definitions VALUES ('ngs_rushing','ngs_rushing_rush_yards_over_expected_per_att','NGS · Rushing yards above expectation per attempt','rush_yards_over_expected_per_att','source units','published REG season observation; never summed');

-- statement
INSERT INTO enrichment_observations SELECT playerid(player_gsis_id),season,'ngs_rushing','ngs_rushing_rush_yards_over_expected_per_att','NGS · Rushing yards above expectation per attempt',try_cast("rush_yards_over_expected_per_att" AS DOUBLE)*1,_asset_id,0 FROM selected_ngs_rushing WHERE (TRUE) AND "rush_yards_over_expected_per_att" IS NOT NULL AND playerid(player_gsis_id) IS NOT NULL;

-- statement
INSERT INTO nflverse_meta.metric_definitions VALUES ('ngs_rushing','ngs_rushing_rush_pct_over_expected','NGS · Rushes above expectation (%)','rush_pct_over_expected','fraction × 100','published REG season observation; never summed');

-- statement
INSERT INTO enrichment_observations SELECT playerid(player_gsis_id),season,'ngs_rushing','ngs_rushing_rush_pct_over_expected','NGS · Rushes above expectation (%)',try_cast("rush_pct_over_expected" AS DOUBLE)*100,_asset_id,0 FROM selected_ngs_rushing WHERE (TRUE) AND "rush_pct_over_expected" IS NOT NULL AND playerid(player_gsis_id) IS NOT NULL;

-- statement
CREATE TEMP VIEW ranked_pfr_passing AS SELECT *,CASE WHEN regexp_full_match(team,'[0-9]+TM') OR team='TOT' THEN 0 ELSE 1 END source_rank FROM pfr_passing;

-- statement
CREATE TEMP VIEW selected_pfr_passing AS SELECT * FROM ranked_pfr_passing QUALIFY source_rank=min(source_rank) OVER(PARTITION BY season,pfr_id) AND count(*) OVER(PARTITION BY season,pfr_id,source_rank)=1;

-- statement
INSERT INTO nflverse_meta.enrichment_ambiguities SELECT 'pfr_passing',season,canonical(NULL,NULL,pfr_id),count(*),'multiple team rows without unique aggregate; rate not averaged' FROM pfr_passing s WHERE NOT EXISTS(SELECT 1 FROM selected_pfr_passing t WHERE t.season=s.season AND t.pfr_id=s.pfr_id) GROUP BY season,pfr_id;

-- statement
INSERT INTO nflverse_meta.metric_definitions VALUES ('pfr_passing','pfr_passing_pocket_time','PFR · Pocket time (seconds)','pocket_time','source units','published REG season observation; never summed');

-- statement
INSERT INTO enrichment_observations SELECT canonical(NULL,NULL,pfr_id),season,'pfr_passing','pfr_passing_pocket_time','PFR · Pocket time (seconds)',try_cast("pocket_time" AS DOUBLE)*1,_asset_id,0 FROM selected_pfr_passing WHERE (TRUE) AND "pocket_time" IS NOT NULL AND canonical(NULL,NULL,pfr_id) IS NOT NULL;

-- statement
INSERT INTO nflverse_meta.metric_definitions VALUES ('pfr_passing','pfr_passing_pressure_pct','PFR · Pressure percentage','pressure_pct','source units','published REG season observation; never summed');

-- statement
INSERT INTO enrichment_observations SELECT canonical(NULL,NULL,pfr_id),season,'pfr_passing','pfr_passing_pressure_pct','PFR · Pressure percentage',try_cast("pressure_pct" AS DOUBLE)*1,_asset_id,0 FROM selected_pfr_passing WHERE (TRUE) AND "pressure_pct" IS NOT NULL AND canonical(NULL,NULL,pfr_id) IS NOT NULL;

-- statement
INSERT INTO nflverse_meta.metric_definitions VALUES ('pfr_passing','pfr_passing_bad_throw_pct','PFR · Bad throw percentage','bad_throw_pct','source units','published REG season observation; never summed');

-- statement
INSERT INTO enrichment_observations SELECT canonical(NULL,NULL,pfr_id),season,'pfr_passing','pfr_passing_bad_throw_pct','PFR · Bad throw percentage',try_cast("bad_throw_pct" AS DOUBLE)*1,_asset_id,0 FROM selected_pfr_passing WHERE (TRUE) AND "bad_throw_pct" IS NOT NULL AND canonical(NULL,NULL,pfr_id) IS NOT NULL;

-- statement
INSERT INTO nflverse_meta.metric_definitions VALUES ('pfr_passing','pfr_passing_on_tgt_pct','PFR · On-target percentage','on_tgt_pct','source units','published REG season observation; never summed');

-- statement
INSERT INTO enrichment_observations SELECT canonical(NULL,NULL,pfr_id),season,'pfr_passing','pfr_passing_on_tgt_pct','PFR · On-target percentage',try_cast("on_tgt_pct" AS DOUBLE)*1,_asset_id,0 FROM selected_pfr_passing WHERE (TRUE) AND "on_tgt_pct" IS NOT NULL AND canonical(NULL,NULL,pfr_id) IS NOT NULL;

-- statement
INSERT INTO nflverse_meta.metric_definitions VALUES ('pfr_passing','pfr_passing_drops','PFR · Dropped passes','drops','source units','published REG season observation; never summed');

-- statement
INSERT INTO enrichment_observations SELECT canonical(NULL,NULL,pfr_id),season,'pfr_passing','pfr_passing_drops','PFR · Dropped passes',try_cast("drops" AS DOUBLE)*1,_asset_id,0 FROM selected_pfr_passing WHERE (TRUE) AND "drops" IS NOT NULL AND canonical(NULL,NULL,pfr_id) IS NOT NULL;

-- statement
INSERT INTO nflverse_meta.metric_definitions VALUES ('pfr_passing','pfr_passing_times_pressured','PFR · Pressures faced','times_pressured','source units','published REG season observation; never summed');

-- statement
INSERT INTO enrichment_observations SELECT canonical(NULL,NULL,pfr_id),season,'pfr_passing','pfr_passing_times_pressured','PFR · Pressures faced',try_cast("times_pressured" AS DOUBLE)*1,_asset_id,0 FROM selected_pfr_passing WHERE (TRUE) AND "times_pressured" IS NOT NULL AND canonical(NULL,NULL,pfr_id) IS NOT NULL;

-- statement
INSERT INTO nflverse_meta.metric_definitions VALUES ('pfr_passing','pfr_passing_times_blitzed','PFR · Blitzes faced','times_blitzed','source units','published REG season observation; never summed');

-- statement
INSERT INTO enrichment_observations SELECT canonical(NULL,NULL,pfr_id),season,'pfr_passing','pfr_passing_times_blitzed','PFR · Blitzes faced',try_cast("times_blitzed" AS DOUBLE)*1,_asset_id,0 FROM selected_pfr_passing WHERE (TRUE) AND "times_blitzed" IS NOT NULL AND canonical(NULL,NULL,pfr_id) IS NOT NULL;

-- statement
INSERT INTO nflverse_meta.metric_definitions VALUES ('pfr_passing','pfr_passing_pa_pass_yards','PFR · Play-action passing yards','pa_pass_yards','source units','published REG season observation; never summed');

-- statement
INSERT INTO enrichment_observations SELECT canonical(NULL,NULL,pfr_id),season,'pfr_passing','pfr_passing_pa_pass_yards','PFR · Play-action passing yards',try_cast("pa_pass_yards" AS DOUBLE)*1,_asset_id,0 FROM selected_pfr_passing WHERE (TRUE) AND "pa_pass_yards" IS NOT NULL AND canonical(NULL,NULL,pfr_id) IS NOT NULL;

-- statement
INSERT INTO nflverse_meta.metric_definitions VALUES ('pfr_passing','pfr_passing_rpo_yards','PFR · RPO yards','rpo_yards','source units','published REG season observation; never summed');

-- statement
INSERT INTO enrichment_observations SELECT canonical(NULL,NULL,pfr_id),season,'pfr_passing','pfr_passing_rpo_yards','PFR · RPO yards',try_cast("rpo_yards" AS DOUBLE)*1,_asset_id,0 FROM selected_pfr_passing WHERE (TRUE) AND "rpo_yards" IS NOT NULL AND canonical(NULL,NULL,pfr_id) IS NOT NULL;

-- statement
CREATE TEMP VIEW ranked_pfr_rushing AS SELECT *,CASE WHEN regexp_full_match(tm,'[0-9]+TM') OR tm='TOT' THEN 0 ELSE 1 END source_rank FROM pfr_rushing;

-- statement
CREATE TEMP VIEW selected_pfr_rushing AS SELECT * FROM ranked_pfr_rushing QUALIFY source_rank=min(source_rank) OVER(PARTITION BY season,pfr_id) AND count(*) OVER(PARTITION BY season,pfr_id,source_rank)=1;

-- statement
INSERT INTO nflverse_meta.enrichment_ambiguities SELECT 'pfr_rushing',season,canonical(NULL,NULL,pfr_id),count(*),'multiple team rows without unique aggregate; rate not averaged' FROM pfr_rushing s WHERE NOT EXISTS(SELECT 1 FROM selected_pfr_rushing t WHERE t.season=s.season AND t.pfr_id=s.pfr_id) GROUP BY season,pfr_id;

-- statement
INSERT INTO nflverse_meta.metric_definitions VALUES ('pfr_rushing','pfr_rushing_ybc','PFR · Rushing yards before contact','ybc','source units','published REG season observation; never summed');

-- statement
INSERT INTO enrichment_observations SELECT canonical(NULL,NULL,pfr_id),season,'pfr_rushing','pfr_rushing_ybc','PFR · Rushing yards before contact',try_cast("ybc" AS DOUBLE)*1,_asset_id,0 FROM selected_pfr_rushing WHERE (TRUE) AND "ybc" IS NOT NULL AND canonical(NULL,NULL,pfr_id) IS NOT NULL;

-- statement
INSERT INTO nflverse_meta.metric_definitions VALUES ('pfr_rushing','pfr_rushing_ybc_att','PFR · Yards before contact per attempt','ybc_att','source units','published REG season observation; never summed');

-- statement
INSERT INTO enrichment_observations SELECT canonical(NULL,NULL,pfr_id),season,'pfr_rushing','pfr_rushing_ybc_att','PFR · Yards before contact per attempt',try_cast("ybc_att" AS DOUBLE)*1,_asset_id,0 FROM selected_pfr_rushing WHERE (TRUE) AND "ybc_att" IS NOT NULL AND canonical(NULL,NULL,pfr_id) IS NOT NULL;

-- statement
INSERT INTO nflverse_meta.metric_definitions VALUES ('pfr_rushing','pfr_rushing_yac','PFR · Rushing yards after contact','yac','source units','published REG season observation; never summed');

-- statement
INSERT INTO enrichment_observations SELECT canonical(NULL,NULL,pfr_id),season,'pfr_rushing','pfr_rushing_yac','PFR · Rushing yards after contact',try_cast("yac" AS DOUBLE)*1,_asset_id,0 FROM selected_pfr_rushing WHERE (TRUE) AND "yac" IS NOT NULL AND canonical(NULL,NULL,pfr_id) IS NOT NULL;

-- statement
INSERT INTO nflverse_meta.metric_definitions VALUES ('pfr_rushing','pfr_rushing_yac_att','PFR · Yards after contact per attempt','yac_att','source units','published REG season observation; never summed');

-- statement
INSERT INTO enrichment_observations SELECT canonical(NULL,NULL,pfr_id),season,'pfr_rushing','pfr_rushing_yac_att','PFR · Yards after contact per attempt',try_cast("yac_att" AS DOUBLE)*1,_asset_id,0 FROM selected_pfr_rushing WHERE (TRUE) AND "yac_att" IS NOT NULL AND canonical(NULL,NULL,pfr_id) IS NOT NULL;

-- statement
INSERT INTO nflverse_meta.metric_definitions VALUES ('pfr_rushing','pfr_rushing_brk_tkl','PFR · Broken tackles','brk_tkl','source units','published REG season observation; never summed');

-- statement
INSERT INTO enrichment_observations SELECT canonical(NULL,NULL,pfr_id),season,'pfr_rushing','pfr_rushing_brk_tkl','PFR · Broken tackles',try_cast("brk_tkl" AS DOUBLE)*1,_asset_id,0 FROM selected_pfr_rushing WHERE (TRUE) AND "brk_tkl" IS NOT NULL AND canonical(NULL,NULL,pfr_id) IS NOT NULL;

-- statement
CREATE TEMP VIEW ranked_pfr_receiving AS SELECT *,CASE WHEN regexp_full_match(tm,'[0-9]+TM') OR tm='TOT' THEN 0 ELSE 1 END source_rank FROM pfr_receiving;

-- statement
CREATE TEMP VIEW selected_pfr_receiving AS SELECT * FROM ranked_pfr_receiving QUALIFY source_rank=min(source_rank) OVER(PARTITION BY season,pfr_id) AND count(*) OVER(PARTITION BY season,pfr_id,source_rank)=1;

-- statement
INSERT INTO nflverse_meta.enrichment_ambiguities SELECT 'pfr_receiving',season,canonical(NULL,NULL,pfr_id),count(*),'multiple team rows without unique aggregate; rate not averaged' FROM pfr_receiving s WHERE NOT EXISTS(SELECT 1 FROM selected_pfr_receiving t WHERE t.season=s.season AND t.pfr_id=s.pfr_id) GROUP BY season,pfr_id;

-- statement
INSERT INTO nflverse_meta.metric_definitions VALUES ('pfr_receiving','pfr_receiving_adot','PFR · Average depth of target (yards)','adot','source units','published REG season observation; never summed');

-- statement
INSERT INTO enrichment_observations SELECT canonical(NULL,NULL,pfr_id),season,'pfr_receiving','pfr_receiving_adot','PFR · Average depth of target (yards)',try_cast("adot" AS DOUBLE)*1,_asset_id,0 FROM selected_pfr_receiving WHERE (TRUE) AND "adot" IS NOT NULL AND canonical(NULL,NULL,pfr_id) IS NOT NULL;

-- statement
INSERT INTO nflverse_meta.metric_definitions VALUES ('pfr_receiving','pfr_receiving_ybc','PFR · Receiving yards before catch','ybc','source units','published REG season observation; never summed');

-- statement
INSERT INTO enrichment_observations SELECT canonical(NULL,NULL,pfr_id),season,'pfr_receiving','pfr_receiving_ybc','PFR · Receiving yards before catch',try_cast("ybc" AS DOUBLE)*1,_asset_id,0 FROM selected_pfr_receiving WHERE (TRUE) AND "ybc" IS NOT NULL AND canonical(NULL,NULL,pfr_id) IS NOT NULL;

-- statement
INSERT INTO nflverse_meta.metric_definitions VALUES ('pfr_receiving','pfr_receiving_yac','PFR · Receiving yards after catch','yac','source units','published REG season observation; never summed');

-- statement
INSERT INTO enrichment_observations SELECT canonical(NULL,NULL,pfr_id),season,'pfr_receiving','pfr_receiving_yac','PFR · Receiving yards after catch',try_cast("yac" AS DOUBLE)*1,_asset_id,0 FROM selected_pfr_receiving WHERE (TRUE) AND "yac" IS NOT NULL AND canonical(NULL,NULL,pfr_id) IS NOT NULL;

-- statement
INSERT INTO nflverse_meta.metric_definitions VALUES ('pfr_receiving','pfr_receiving_drop','PFR · Dropped targets','drop','source units','published REG season observation; never summed');

-- statement
INSERT INTO enrichment_observations SELECT canonical(NULL,NULL,pfr_id),season,'pfr_receiving','pfr_receiving_drop','PFR · Dropped targets',try_cast("drop" AS DOUBLE)*1,_asset_id,0 FROM selected_pfr_receiving WHERE (TRUE) AND "drop" IS NOT NULL AND canonical(NULL,NULL,pfr_id) IS NOT NULL;

-- statement
INSERT INTO nflverse_meta.metric_definitions VALUES ('pfr_receiving','pfr_receiving_drop_percent','PFR · Drop percentage','drop_percent','fraction × 100','published REG season observation; never summed');

-- statement
INSERT INTO enrichment_observations SELECT canonical(NULL,NULL,pfr_id),season,'pfr_receiving','pfr_receiving_drop_percent','PFR · Drop percentage',try_cast("drop_percent" AS DOUBLE)*100,_asset_id,0 FROM selected_pfr_receiving WHERE (TRUE) AND "drop_percent" IS NOT NULL AND canonical(NULL,NULL,pfr_id) IS NOT NULL;

-- statement
INSERT INTO nflverse_meta.metric_definitions VALUES ('pfr_receiving','pfr_receiving_brk_tkl','PFR · Broken tackles after catch','brk_tkl','source units','published REG season observation; never summed');

-- statement
INSERT INTO enrichment_observations SELECT canonical(NULL,NULL,pfr_id),season,'pfr_receiving','pfr_receiving_brk_tkl','PFR · Broken tackles after catch',try_cast("brk_tkl" AS DOUBLE)*1,_asset_id,0 FROM selected_pfr_receiving WHERE (TRUE) AND "brk_tkl" IS NOT NULL AND canonical(NULL,NULL,pfr_id) IS NOT NULL;

-- statement
CREATE TEMP VIEW ranked_pfr_defensive AS SELECT *,CASE WHEN regexp_full_match(tm,'[0-9]+TM') OR tm='TOT' THEN 0 ELSE 1 END source_rank FROM pfr_defensive;

-- statement
CREATE TEMP VIEW selected_pfr_defensive AS SELECT * FROM ranked_pfr_defensive QUALIFY source_rank=min(source_rank) OVER(PARTITION BY season,pfr_id) AND count(*) OVER(PARTITION BY season,pfr_id,source_rank)=1;

-- statement
INSERT INTO nflverse_meta.enrichment_ambiguities SELECT 'pfr_defensive',season,canonical(NULL,NULL,pfr_id),count(*),'multiple team rows without unique aggregate; rate not averaged' FROM pfr_defensive s WHERE NOT EXISTS(SELECT 1 FROM selected_pfr_defensive t WHERE t.season=s.season AND t.pfr_id=s.pfr_id) GROUP BY season,pfr_id;

-- statement
INSERT INTO nflverse_meta.metric_definitions VALUES ('pfr_defensive','pfr_defensive_tgt','PFR · Targets in coverage','tgt','source units','published REG season observation; never summed');

-- statement
INSERT INTO enrichment_observations SELECT canonical(NULL,NULL,pfr_id),season,'pfr_defensive','pfr_defensive_tgt','PFR · Targets in coverage',try_cast("tgt" AS DOUBLE)*1,_asset_id,0 FROM selected_pfr_defensive WHERE (TRUE) AND "tgt" IS NOT NULL AND canonical(NULL,NULL,pfr_id) IS NOT NULL;

-- statement
INSERT INTO nflverse_meta.metric_definitions VALUES ('pfr_defensive','pfr_defensive_cmp_percent','PFR · Completion percentage allowed','cmp_percent','fraction × 100','published REG season observation; never summed');

-- statement
INSERT INTO enrichment_observations SELECT canonical(NULL,NULL,pfr_id),season,'pfr_defensive','pfr_defensive_cmp_percent','PFR · Completion percentage allowed',try_cast("cmp_percent" AS DOUBLE)*100,_asset_id,0 FROM selected_pfr_defensive WHERE (TRUE) AND "cmp_percent" IS NOT NULL AND canonical(NULL,NULL,pfr_id) IS NOT NULL;

-- statement
INSERT INTO nflverse_meta.metric_definitions VALUES ('pfr_defensive','pfr_defensive_yds','PFR · Coverage yards allowed','yds','source units','published REG season observation; never summed');

-- statement
INSERT INTO enrichment_observations SELECT canonical(NULL,NULL,pfr_id),season,'pfr_defensive','pfr_defensive_yds','PFR · Coverage yards allowed',try_cast("yds" AS DOUBLE)*1,_asset_id,0 FROM selected_pfr_defensive WHERE (TRUE) AND "yds" IS NOT NULL AND canonical(NULL,NULL,pfr_id) IS NOT NULL;

-- statement
INSERT INTO nflverse_meta.metric_definitions VALUES ('pfr_defensive','pfr_defensive_rat','PFR · Passer rating allowed','rat','source units','published REG season observation; never summed');

-- statement
INSERT INTO enrichment_observations SELECT canonical(NULL,NULL,pfr_id),season,'pfr_defensive','pfr_defensive_rat','PFR · Passer rating allowed',try_cast("rat" AS DOUBLE)*1,_asset_id,0 FROM selected_pfr_defensive WHERE (TRUE) AND "rat" IS NOT NULL AND canonical(NULL,NULL,pfr_id) IS NOT NULL;

-- statement
INSERT INTO nflverse_meta.metric_definitions VALUES ('pfr_defensive','pfr_defensive_bltz','PFR · Blitzes','bltz','source units','published REG season observation; never summed');

-- statement
INSERT INTO enrichment_observations SELECT canonical(NULL,NULL,pfr_id),season,'pfr_defensive','pfr_defensive_bltz','PFR · Blitzes',try_cast("bltz" AS DOUBLE)*1,_asset_id,0 FROM selected_pfr_defensive WHERE (TRUE) AND "bltz" IS NOT NULL AND canonical(NULL,NULL,pfr_id) IS NOT NULL;

-- statement
INSERT INTO nflverse_meta.metric_definitions VALUES ('pfr_defensive','pfr_defensive_hrry','PFR · Hurries','hrry','source units','published REG season observation; never summed');

-- statement
INSERT INTO enrichment_observations SELECT canonical(NULL,NULL,pfr_id),season,'pfr_defensive','pfr_defensive_hrry','PFR · Hurries',try_cast("hrry" AS DOUBLE)*1,_asset_id,0 FROM selected_pfr_defensive WHERE (TRUE) AND "hrry" IS NOT NULL AND canonical(NULL,NULL,pfr_id) IS NOT NULL;

-- statement
INSERT INTO nflverse_meta.metric_definitions VALUES ('pfr_defensive','pfr_defensive_prss','PFR · Pressures','prss','source units','published REG season observation; never summed');

-- statement
INSERT INTO enrichment_observations SELECT canonical(NULL,NULL,pfr_id),season,'pfr_defensive','pfr_defensive_prss','PFR · Pressures',try_cast("prss" AS DOUBLE)*1,_asset_id,0 FROM selected_pfr_defensive WHERE (TRUE) AND "prss" IS NOT NULL AND canonical(NULL,NULL,pfr_id) IS NOT NULL;

-- statement
INSERT INTO nflverse_meta.metric_definitions VALUES ('pfr_defensive','pfr_defensive_m_tkl','PFR · Missed tackles','m_tkl','source units','published REG season observation; never summed');

-- statement
INSERT INTO enrichment_observations SELECT canonical(NULL,NULL,pfr_id),season,'pfr_defensive','pfr_defensive_m_tkl','PFR · Missed tackles',try_cast("m_tkl" AS DOUBLE)*1,_asset_id,0 FROM selected_pfr_defensive WHERE (TRUE) AND "m_tkl" IS NOT NULL AND canonical(NULL,NULL,pfr_id) IS NOT NULL;

-- statement
INSERT INTO nflverse_meta.metric_definitions VALUES ('pfr_defensive','pfr_defensive_m_tkl_percent','PFR · Missed tackle percentage','m_tkl_percent','fraction × 100','published REG season observation; never summed');

-- statement
INSERT INTO enrichment_observations SELECT canonical(NULL,NULL,pfr_id),season,'pfr_defensive','pfr_defensive_m_tkl_percent','PFR · Missed tackle percentage',try_cast("m_tkl_percent" AS DOUBLE)*100,_asset_id,0 FROM selected_pfr_defensive WHERE (TRUE) AND "m_tkl_percent" IS NOT NULL AND canonical(NULL,NULL,pfr_id) IS NOT NULL;

-- statement
CREATE TEMP VIEW draft_context AS SELECT p.id,p.season AS serving_season,d.* FROM football_staging.players p JOIN mapped_draft_picks d ON p.id=d.resolved_id QUALIFY row_number() OVER(PARTITION BY p.id,p.season ORDER BY d.season,d.pick)=1;

-- statement
INSERT INTO enrichment_observations SELECT id,serving_season,'draft','draftYear','Draft year'||' ('||season::VARCHAR||')',"season"::DOUBLE,_asset_id,0 FROM draft_context WHERE "season" IS NOT NULL;

-- statement
INSERT INTO enrichment_observations SELECT id,serving_season,'draft','draftRound','Draft round'||' ('||season::VARCHAR||')',"round"::DOUBLE,_asset_id,0 FROM draft_context WHERE "round" IS NOT NULL;

-- statement
INSERT INTO enrichment_observations SELECT id,serving_season,'draft','draftPick','Overall draft pick'||' ('||season::VARCHAR||')',"pick"::DOUBLE,_asset_id,0 FROM draft_context WHERE "pick" IS NOT NULL;

-- statement
CREATE TEMP VIEW combine_context AS SELECT p.id,p.season AS serving_season,c.* FROM football_staging.players p JOIN mapped_combine c ON p.id=c.resolved_id QUALIFY row_number() OVER(PARTITION BY p.id,p.season ORDER BY c.season DESC,c._asset_id)=1;

-- statement
INSERT INTO enrichment_observations SELECT id,serving_season,'combine','fortyYardDash','40-yard dash (seconds)'||' ('||season::VARCHAR||')',"forty"::DOUBLE,_asset_id,0 FROM combine_context WHERE "forty" IS NOT NULL;

-- statement
INSERT INTO enrichment_observations SELECT id,serving_season,'combine','benchPress','Bench press (reps)'||' ('||season::VARCHAR||')',"bench"::DOUBLE,_asset_id,0 FROM combine_context WHERE "bench" IS NOT NULL;

-- statement
INSERT INTO enrichment_observations SELECT id,serving_season,'combine','verticalJump','Vertical jump (inches)'||' ('||season::VARCHAR||')',"vertical"::DOUBLE,_asset_id,0 FROM combine_context WHERE "vertical" IS NOT NULL;

-- statement
INSERT INTO enrichment_observations SELECT id,serving_season,'combine','broadJump','Broad jump (inches)'||' ('||season::VARCHAR||')',"broad_jump"::DOUBLE,_asset_id,0 FROM combine_context WHERE "broad_jump" IS NOT NULL;

-- statement
INSERT INTO enrichment_observations SELECT id,serving_season,'combine','threeCone','Three-cone drill (seconds)'||' ('||season::VARCHAR||')',"cone"::DOUBLE,_asset_id,0 FROM combine_context WHERE "cone" IS NOT NULL;

-- statement
INSERT INTO enrichment_observations SELECT id,serving_season,'combine','shuttle','20-yard shuttle (seconds)'||' ('||season::VARCHAR||')',"shuttle"::DOUBLE,_asset_id,0 FROM combine_context WHERE "shuttle" IS NOT NULL;

-- statement
INSERT INTO enrichment_observations SELECT player_id,season,'snaps','offenseSnaps','Offensive snaps (observed REG games)',sum(offense_snaps),min(_asset_id),0 FROM matched_snaps WHERE game_type='REG' AND player_id IS NOT NULL GROUP BY player_id,season HAVING count(offense_snaps)>0;

-- statement
INSERT INTO enrichment_observations SELECT player_id,season,'snaps','defenseSnaps','Defensive snaps (observed REG games)',sum(defense_snaps),min(_asset_id),0 FROM matched_snaps WHERE game_type='REG' AND player_id IS NOT NULL GROUP BY player_id,season HAVING count(defense_snaps)>0;

-- statement
INSERT INTO enrichment_observations SELECT player_id,season,'snaps','specialTeamsSnaps','Special teams snaps (observed REG games)',sum(st_snaps),min(_asset_id),0 FROM matched_snaps WHERE game_type='REG' AND player_id IS NOT NULL GROUP BY player_id,season HAVING count(st_snaps)>0;

-- statement
CREATE TABLE nflverse_meta.enrichment_quality_flags AS SELECT player_id,season,category,key,value,asset_id,CASE WHEN NOT isfinite(value) THEN 'nonfinite source value; excluded from serving' ELSE 'percentage outside 0–100; source observation retained' END reason FROM enrichment_observations WHERE NOT isfinite(value) OR ((lower(label) LIKE '%percentage%' OR strpos(label,'(%)')>0) AND (value<0 OR value>100) AND key NOT LIKE '%above_expectation%');

-- statement
DELETE FROM enrichment_observations WHERE NOT isfinite(value);

-- statement
CREATE TABLE football_analytics.player_enrichment AS WITH selected AS (SELECT * FROM enrichment_observations QUALIFY row_number() OVER(PARTITION BY player_id,season,category,key ORDER BY priority,asset_id)=1), metrics AS (SELECT player_id,season,to_json(list(json_object('category',category,'key',key,'label',label,'value',value,'displayValue',printf('%g',value)) ORDER BY category,key)) metrics FROM selected GROUP BY player_id,season), input_assets AS (SELECT player_id,season,asset_id FROM selected UNION SELECT player_id,season,asset_id FROM nflverse_meta.biography_provenance), sources AS (SELECT i.player_id,i.season,to_json(list(DISTINCT json_object('name','nflverse '||a.family,'url',a.source_url,'retrievedAt',a.retrieved_at::VARCHAR,'rows',a.rows,'license','CC-BY-4.0; nflverse and original sources. Images retain third-party rights.'))) sources FROM input_assets i JOIN nflverse_meta.assets a USING(asset_id) GROUP BY i.player_id,i.season) SELECT p.id player_id,p.season,coalesce(m.metrics,'[]'::JSON) metrics,coalesce(s.sources,'[]'::JSON) sources FROM football_analytics.players p LEFT JOIN metrics m ON m.player_id=p.id AND m.season=p.season LEFT JOIN sources s ON s.player_id=p.id AND s.season=p.season;

-- statement
CREATE TABLE football_analytics.player_aliases AS SELECT alias_id,min(player_id) player_id FROM alias_candidates c WHERE alias_id IS NOT NULL AND player_id IS NOT NULL AND EXISTS(SELECT 1 FROM football_analytics.players p WHERE p.id=c.player_id) GROUP BY alias_id HAVING count(DISTINCT player_id)=1;

-- statement
CREATE TABLE football_analytics.game_aliases AS SELECT espn(espn) alias_id,min(game_id) game_id FROM schedules WHERE espn(espn) IS NOT NULL AND game_id IN(SELECT id FROM football_staging.games) GROUP BY espn(espn) HAVING count(DISTINCT game_id)=1;

-- statement
CREATE TABLE football_analytics.season_catalog AS WITH years AS (SELECT season FROM football_analytics.players UNION SELECT season FROM football_staging.games), source_ids AS (SELECT season,asset_id FROM nflverse_meta.biography_provenance UNION SELECT season,asset_id FROM enrichment_observations UNION SELECT g.season,a.asset_id FROM years g JOIN nflverse_meta.assets a ON a.family IN('schedules','teams','players') AND a.repository='nflverse-data'), sources AS (SELECT i.season,to_json(list(DISTINCT json_object('name','nflverse '||a.family,'url',a.source_url,'retrievedAt',a.retrieved_at::VARCHAR,'rows',a.rows,'license','CC-BY-4.0; nflverse and original sources. Images retain third-party rights.'))) sources FROM source_ids i JOIN nflverse_meta.assets a USING(asset_id) GROUP BY i.season) SELECT y.season,EXISTS(SELECT 1 FROM football_staging.games g WHERE g.season=y.season) has_schedule,(SELECT count(*) FROM football_analytics.players p WHERE p.season=y.season) player_count,(SELECT count(*) FROM football_staging.teams t WHERE t.season=y.season) team_count,s.sources FROM years y JOIN sources s USING(season);

-- statement
CREATE TABLE football_analytics.team_players AS WITH membership AS (SELECT season,id player_id,team_id FROM resolved_rosters WHERE team_id IS NOT NULL UNION SELECT season,player_id,team_id FROM football_staging.game_players UNION SELECT season,id,team_id FROM football_staging.players WHERE team_id IS NOT NULL), stats AS (SELECT p.season,p.team_id,p.player_id,sum(try_cast((j.value->>'value') AS DOUBLE)) FILTER(WHERE (j.value->>'key')='passingYards') AS "passingYards",sum(try_cast((j.value->>'value') AS DOUBLE)) FILTER(WHERE (j.value->>'key')='passingTouchdowns') AS "passingTds",sum(try_cast((j.value->>'value') AS DOUBLE)) FILTER(WHERE (j.value->>'key')='interceptions') AS "interceptions",sum(try_cast((j.value->>'value') AS DOUBLE)) FILTER(WHERE (j.value->>'key')='rushingYards') AS "rushingYards",sum(try_cast((j.value->>'value') AS DOUBLE)) FILTER(WHERE (j.value->>'key')='rushingTouchdowns') AS "rushingTds",sum(try_cast((j.value->>'value') AS DOUBLE)) FILTER(WHERE (j.value->>'key')='receivingYards') AS "receivingYards",sum(try_cast((j.value->>'value') AS DOUBLE)) FILTER(WHERE (j.value->>'key')='receivingTouchdowns') AS "receivingTds",sum(try_cast((j.value->>'value') AS DOUBLE)) FILTER(WHERE (j.value->>'key')='receptions') AS "receptions",sum(try_cast((j.value->>'value') AS DOUBLE)) FILTER(WHERE (j.value->>'key')='receivingTargets') AS "targets" FROM football_staging.game_players p,json_each(p.metrics) j WHERE p.season_type=2 GROUP BY 1,2,3), appearances AS (SELECT season,team_id,player_id,count(DISTINCT game_id) games FROM football_staging.game_players WHERE season_type=2 GROUP BY 1,2,3) SELECT m.season,m.team_id,m.player_id,json_merge_patch(p.payload,json_object('team',m.team_id)) payload FROM membership m JOIN football_analytics.players p ON p.id=m.player_id AND p.season=m.season JOIN football_staging.teams t ON t.id=m.team_id AND t.season=m.season;

-- statement
CREATE TEMP TABLE team_player_stats AS SELECT p.season,p.team_id,p.player_id,sum(try_cast((j.value->>'value') AS DOUBLE)) FILTER(WHERE (j.value->>'key')='passingYards') AS "passingYards",sum(try_cast((j.value->>'value') AS DOUBLE)) FILTER(WHERE (j.value->>'key')='passingTouchdowns') AS "passingTds",sum(try_cast((j.value->>'value') AS DOUBLE)) FILTER(WHERE (j.value->>'key')='interceptions') AS "interceptions",sum(try_cast((j.value->>'value') AS DOUBLE)) FILTER(WHERE (j.value->>'key')='rushingYards') AS "rushingYards",sum(try_cast((j.value->>'value') AS DOUBLE)) FILTER(WHERE (j.value->>'key')='rushingTouchdowns') AS "rushingTds",sum(try_cast((j.value->>'value') AS DOUBLE)) FILTER(WHERE (j.value->>'key')='receivingYards') AS "receivingYards",sum(try_cast((j.value->>'value') AS DOUBLE)) FILTER(WHERE (j.value->>'key')='receivingTouchdowns') AS "receivingTds",sum(try_cast((j.value->>'value') AS DOUBLE)) FILTER(WHERE (j.value->>'key')='receptions') AS "receptions",sum(try_cast((j.value->>'value') AS DOUBLE)) FILTER(WHERE (j.value->>'key')='receivingTargets') AS "targets" FROM football_staging.game_players p,json_each(p.metrics) j WHERE p.season_type=2 GROUP BY 1,2,3;

-- statement
CREATE TEMP TABLE team_appearances AS SELECT season,team_id,player_id,count(DISTINCT game_id) games FROM football_staging.game_players WHERE season_type=2 GROUP BY 1,2,3;

-- statement
UPDATE football_analytics.team_players p SET payload=json_object('id',p.payload->'id','name',p.payload->'name','position',p.payload->'position','team',p.payload->'team','jersey',p.payload->'jersey','height',p.payload->'height','weight',p.payload->'weight','college',p.payload->'college','headshot',p.payload->'headshot','status',p.payload->'status','season',p.payload->'season','games',a.games,'passingYards',s."passingYards",'passingTds',s."passingTds",'interceptions',s."interceptions",'rushingYards',s."rushingYards",'rushingTds',s."rushingTds",'receivingYards',s."receivingYards",'receivingTds',s."receivingTds",'receptions',s."receptions",'targets',s."targets",'fantasyPoints',NULL,'rating',NULL) FROM (SELECT p.season,p.team_id,p.player_id,s.* EXCLUDE(season,team_id,player_id) FROM football_analytics.team_players p LEFT JOIN team_player_stats s USING(season,team_id,player_id)) s LEFT JOIN team_appearances a USING(season,team_id,player_id) WHERE p.season=s.season AND p.team_id=s.team_id AND p.player_id=s.player_id;

-- statement
CREATE TEMP TABLE summary_keys(key VARCHAR,label VARCHAR,priority INTEGER);

-- statement
INSERT INTO summary_keys VALUES ('soloTackles','Solo tackles','0');

-- statement
INSERT INTO summary_keys VALUES ('sacks','Sacks','1');

-- statement
INSERT INTO summary_keys VALUES ('defensiveInterceptions','Interceptions','2');

-- statement
INSERT INTO summary_keys VALUES ('fieldGoalsMade','Field goals made','3');

-- statement
INSERT INTO summary_keys VALUES ('fieldGoalAttempts','Field goal attempts','4');

-- statement
INSERT INTO summary_keys VALUES ('punts','Punts','5');

-- statement
INSERT INTO summary_keys VALUES ('puntYards','Punt yards','6');

-- statement
INSERT INTO summary_keys VALUES ('offenseSnaps','Offensive snaps','7');

-- statement
INSERT INTO summary_keys VALUES ('defenseSnaps','Defensive snaps','8');

-- statement
INSERT INTO summary_keys VALUES ('specialTeamsSnaps','Special teams snaps','9');

-- statement
CREATE TEMP TABLE summary_facts AS SELECT p.season,p.player_id,p.team_id,(j.value->>'category') category,k.key,k.label,k.priority,sum(try_cast((j.value->>'value') AS DOUBLE)) AS value FROM football_staging.game_players p,json_each(p.metrics) j JOIN summary_keys k ON k.key=(j.value->>'key') WHERE p.season_type=2 GROUP BY 1,2,3,4,5,6,7;

-- statement
CREATE OR REPLACE TEMP TABLE compact_summary AS SELECT season,player_id,to_json(list(json_object('category',category,'key',key,'label',label,'value',value,'displayValue',printf('%g',value)) ORDER BY priority)) metrics FROM (SELECT season,player_id,category,key,label,priority,sum(value) AS value FROM summary_facts GROUP BY ALL) GROUP BY season,player_id;

-- statement
UPDATE football_analytics.players p SET payload=json_merge_patch(p.payload,json_object('summaryMetrics',s.metrics)) FROM compact_summary s WHERE p.season=s.season AND p.id=s.player_id;

-- statement
CREATE OR REPLACE TEMP TABLE compact_summary AS SELECT season,player_id,team_id,to_json(list(json_object('category',category,'key',key,'label',label,'value',value,'displayValue',printf('%g',value)) ORDER BY priority)) metrics FROM (SELECT season,player_id,team_id,category,key,label,priority,sum(value) AS value FROM summary_facts GROUP BY ALL) GROUP BY season,player_id,team_id;

-- statement
UPDATE football_analytics.team_players p SET payload=json_merge_patch(p.payload,json_object('summaryMetrics',s.metrics)) FROM compact_summary s WHERE p.season=s.season AND p.player_id=s.player_id AND p.team_id=s.team_id;

-- statement
CREATE TABLE nflverse_meta.source_usage AS SELECT a.repository,a.family,a.variant,sum(a.rows) source_rows,CASE WHEN a.variant IN(SELECT variant FROM nflverse_meta.serving_inputs) OR a.variant IN ('nflverse_data__weekly_rosters__roster_weekly_year','nflverse_data__misc__pfr_rosters','nflverse_data__draft_picks__draft_picks','nflverse_data__combine__combine','nflverse_data__snap_counts__snap_counts_year','nflverse_data__nextgen_stats__ngs_passing','nflverse_data__nextgen_stats__ngs_receiving','nflverse_data__nextgen_stats__ngs_rushing','nflverse_data__pfr_advstats__advstats_season_pass','nflverse_data__pfr_advstats__advstats_season_rec','nflverse_data__pfr_advstats__advstats_season_rush','nflverse_data__pfr_advstats__advstats_season_def') THEN 'serving' ELSE 'raw_only' END status,CASE WHEN (a.license->>'id')<>'CC-BY-4.0' THEN 'License boundary: retained privately, excluded from serving.' WHEN a.family IN('injuries','depth_charts','contracts','trades','officials') THEN 'Available raw context; not season performance totals. No fabricated current status or contract valuation.' WHEN a.variant IN(SELECT variant FROM nflverse_meta.serving_inputs) OR a.variant IN ('nflverse_data__weekly_rosters__roster_weekly_year','nflverse_data__misc__pfr_rosters','nflverse_data__draft_picks__draft_picks','nflverse_data__combine__combine','nflverse_data__snap_counts__snap_counts_year','nflverse_data__nextgen_stats__ngs_passing','nflverse_data__nextgen_stats__ngs_receiving','nflverse_data__nextgen_stats__ngs_rushing','nflverse_data__pfr_advstats__advstats_season_pass','nflverse_data__pfr_advstats__advstats_season_rec','nflverse_data__pfr_advstats__advstats_season_rush','nflverse_data__pfr_advstats__advstats_season_def') THEN 'Selected canonical input; source precedence and identity exceptions audited separately.' ELSE 'Overlapping/versioned or specialized source retained raw; do not sum with canonical weekly facts.' END note FROM nflverse_meta.assets a GROUP BY a.repository,a.family,a.variant,(a.license->>'id');

-- statement
CREATE TABLE nflverse_meta.coverage_audit AS SELECT season,count(*) player_seasons,count(*) FILTER(WHERE starts_with(id,'roster-')) local_identity_players,count(*) FILTER(WHERE (payload->>'height') IS NULL) missing_height,count(*) FILTER(WHERE (payload->>'weight') IS NULL) missing_weight,count(*) FILTER(WHERE (payload->>'college') IS NULL) missing_college,count(*) FILTER(WHERE (payload->>'headshot') IS NULL) missing_headshot FROM football_analytics.players GROUP BY season;

-- statement
CREATE TABLE nflverse_meta.publication_counts AS SELECT 'player_seasons' metric,count(*) AS value FROM football_analytics.players UNION ALL SELECT 'roster_only_player_seasons',count(*) FROM football_analytics.players WHERE season NOT IN(SELECT season FROM football_staging.games) UNION ALL SELECT 'team_memberships',count(*) FROM football_analytics.team_players UNION ALL SELECT 'enriched_player_seasons',count(*) FROM football_analytics.player_enrichment WHERE json_array_length(metrics)>0 UNION ALL SELECT 'zero_snap_rows_not_appearances',count(*) FROM matched_snaps WHERE coalesce(offense_snaps,0)=0 AND coalesce(defense_snaps,0)=0 AND coalesce(st_snaps,0)=0;
