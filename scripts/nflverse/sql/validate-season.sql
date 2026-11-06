-- NFLverse serving model. Executed in order by model.ts.
-- check: profile_caps
WITH validation_games AS (SELECT * FROM football_staging.games WHERE season={{season}}) SELECT count(*) FROM validation_games WHERE json_array_length(profile->'plays')>1000 OR json_array_length(profile->'playerStats')>200 OR json_array_length(profile->'teams')<>2 OR json_array_length(profile->'teamStats')>2;

-- statement
-- check: profile_embedded_game
WITH validation_games AS (SELECT * FROM football_staging.games WHERE season={{season}}) SELECT count(*) FROM validation_games WHERE (profile->'game')::VARCHAR<>payload::VARCHAR;

-- statement
-- check: profile_stat_counts
WITH validation_games AS (SELECT * FROM football_staging.games WHERE season={{season}}) SELECT count(*) FROM validation_games g WHERE json_array_length(profile->'playerStats')<>(SELECT count(*) FROM football_staging.game_players p WHERE p.game_id=g.id) OR json_array_length(profile->'teamStats')<>(SELECT count(*) FROM football_staging.game_teams t WHERE t.game_id=g.id);

-- statement
-- check: profile_play_counts
WITH validation_games AS (SELECT * FROM football_staging.games WHERE season={{season}}) SELECT count(*) FROM validation_games g JOIN nflverse_meta.play_coverage p ON p.game_id=g.id WHERE json_array_length(g.profile->'plays')<>p.served_plays;

-- statement
-- check: profile_keys
WITH validation_games AS (SELECT * FROM football_staging.games WHERE season={{season}}) SELECT count(*) FROM validation_games WHERE list_sort(json_keys(profile)) IS DISTINCT FROM ['game','playerStats','plays','sources','teamStats','teams'];

-- statement
-- check: profile_game_ids
WITH validation_games AS (SELECT * FROM football_staging.games WHERE season={{season}}) SELECT count(*) FROM validation_games WHERE regexp_full_match(profile->'game'->>'id','[0-9]{4}_[0-9]{2}_[A-Z]{2,3}_[A-Z]{2,3}') IS NOT TRUE;

-- statement
-- check: profile_play_ids
WITH validation_games AS (SELECT * FROM football_staging.games WHERE season={{season}}) SELECT count(*) FROM (SELECT id FROM (SELECT id, unnest((profile->'plays')::JSON[]) AS play FROM validation_games) GROUP BY id HAVING count(*)<>count(DISTINCT play->>'id'));

-- statement
-- check: profile_player_keys
WITH validation_games AS (SELECT * FROM football_staging.games WHERE season={{season}}) SELECT count(*) FROM (SELECT unnest((profile->'playerStats')::JSON[]) AS player_stat FROM validation_games) WHERE list_sort(json_keys(player_stat->'player')) IS DISTINCT FROM ['college','fantasyPoints','games','headshot','height','id','interceptions','jersey','name','passingTds','passingYards','position','rating','receivingTds','receivingYards','receptions','rushingTds','rushingYards','season','status','targets','team','weight'];

-- statement
-- check: profile_player_teams
WITH validation_games AS (SELECT * FROM football_staging.games WHERE season={{season}}) SELECT count(*) FROM (SELECT list_transform((profile->'teams')::JSON[], t -> (t->>'id')) AS teams, unnest((profile->'playerStats')::JSON[]) AS player_stat FROM validation_games) WHERE list_contains(teams,player_stat->'player'->>'team') IS NOT TRUE;

-- statement
-- check: profile_metric_keys
WITH validation_games AS (SELECT * FROM football_staging.games WHERE season={{season}}) SELECT count(*) FROM (SELECT unnest((player_stat->'metrics')::JSON[]) AS metric FROM (SELECT unnest((profile->'playerStats')::JSON[]) AS player_stat FROM validation_games)) WHERE list_sort(json_keys(metric)) IS DISTINCT FROM ['category','displayValue','key','label','value'];

-- statement
-- check: profile_metric_grain
WITH validation_games AS (SELECT * FROM football_staging.games WHERE season={{season}}) SELECT count(*) FROM (SELECT id,player_id,team_id,metric->>'category',metric->>'key' FROM (SELECT id, player_stat->'player'->>'id' AS player_id, player_stat->'player'->>'team' AS team_id, unnest((player_stat->'metrics')::JSON[]) AS metric FROM (SELECT id,unnest((profile->'playerStats')::JSON[]) AS player_stat FROM validation_games)) GROUP BY ALL HAVING count(*)>1);

-- statement
-- check: profile_source_contract
WITH validation_games AS (SELECT * FROM football_staging.games WHERE season={{season}}) SELECT count(*) FROM (SELECT unnest((profile->'sources')::JSON[]) AS source FROM validation_games) WHERE starts_with(source->>'license','CC-BY-4.0') IS NOT TRUE OR try_cast(source->>'rows' AS BIGINT) IS NULL OR try_cast(source->>'rows' AS BIGINT)<0;
