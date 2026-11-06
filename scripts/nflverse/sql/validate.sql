-- NFLverse serving model. Executed in order by model.ts.
-- check: unique:football_staging.teams
SELECT count(*) FROM (SELECT season,id FROM football_staging.teams GROUP BY season,id HAVING count(*)>1);

-- statement
-- check: unique:football_staging.players
SELECT count(*) FROM (SELECT season,id FROM football_staging.players GROUP BY season,id HAVING count(*)>1);

-- statement
-- check: unique:football_staging.game_teams
SELECT count(*) FROM (SELECT game_id,team_id FROM football_staging.game_teams GROUP BY game_id,team_id HAVING count(*)>1);

-- statement
-- check: unique:football_staging.game_players
SELECT count(*) FROM (SELECT game_id,player_id,team_id FROM football_staging.game_players GROUP BY game_id,player_id,team_id HAVING count(*)>1);

-- statement
-- check: unique:football_staging.coverage
SELECT count(*) FROM (SELECT season,season_type FROM football_staging.coverage GROUP BY season,season_type HAVING count(*)>1);

-- statement
-- check: unique:football_analytics.players
SELECT count(*) FROM (SELECT season,id FROM football_analytics.players GROUP BY season,id HAVING count(*)>1);

-- statement
-- check: unique:football_analytics.player_metrics
SELECT count(*) FROM (SELECT season,season_type,player_id,category,key FROM football_analytics.player_metrics GROUP BY season,season_type,player_id,category,key HAVING count(*)>1);

-- statement
-- check: unique:football_analytics.team_metrics
SELECT count(*) FROM (SELECT season,season_type,team_id FROM football_analytics.team_metrics GROUP BY season,season_type,team_id HAVING count(*)>1);

-- statement
-- check: unique:football_analytics.team_boxscore_metrics
SELECT count(*) FROM (SELECT season,season_type,team_id,key FROM football_analytics.team_boxscore_metrics GROUP BY season,season_type,team_id,key HAVING count(*)>1);

-- statement
-- check: unique:football_analytics.player_aliases
SELECT count(*) FROM (SELECT alias_id FROM football_analytics.player_aliases GROUP BY alias_id HAVING count(*)>1);

-- statement
-- check: unique:football_analytics.game_aliases
SELECT count(*) FROM (SELECT alias_id FROM football_analytics.game_aliases GROUP BY alias_id HAVING count(*)>1);

-- statement
-- check: unique:football_analytics.player_enrichment
SELECT count(*) FROM (SELECT season,player_id FROM football_analytics.player_enrichment GROUP BY season,player_id HAVING count(*)>1);

-- statement
-- check: unique:football_analytics.season_catalog
SELECT count(*) FROM (SELECT season FROM football_analytics.season_catalog GROUP BY season HAVING count(*)>1);

-- statement
-- check: unique:football_analytics.team_players
SELECT count(*) FROM (SELECT season,team_id,player_id FROM football_analytics.team_players GROUP BY season,team_id,player_id HAVING count(*)>1);

-- statement
-- check: all_schedule_games_served
SELECT abs((SELECT count(*) FROM games)-(SELECT count(*) FROM football_staging.games));

-- statement
-- check: player_week_rows_accounted
SELECT abs((SELECT count(*) FROM stats_player)-(SELECT count(*) FROM nflverse_meta.game_player_inputs WHERE source_kind='weekly_stats')-(SELECT coalesce(sum(rows),0) FROM nflverse_meta.exclusions WHERE kind='player_game'));

-- statement
-- check: team_week_rows_accounted
SELECT abs((SELECT count(*) FROM stats_team)-(SELECT count(*) FROM football_staging.game_teams)-(SELECT coalesce(sum(rows),0) FROM nflverse_meta.exclusions WHERE kind='team_game'));

-- statement
-- check: weekly_schedule_context
SELECT count(*) FROM player_games p JOIN games g ON g.id=p.serving_game_id WHERE p.season<>g.season OR p.week<>g.week OR stype(p.season_type)<>g.season_type;

-- statement
-- check: passing_source_reconciliation
SELECT count(*) FROM (SELECT s.season,s.id,sum(s.passing_yards) AS yards FROM player_games s JOIN football_staging.game_players p ON p.game_id=s.serving_game_id AND p.player_id=s.id AND p.team_id=s.team_id WHERE s.season_type='REG' GROUP BY s.season,s.id) s JOIN football_analytics.player_metrics m ON m.season=s.season AND m.player_id=s.id AND m.season_type=2 AND m.category='passing' AND m.key='passingYards' WHERE s.yards IS DISTINCT FROM m.value;

-- statement
-- check: rushing_source_reconciliation
SELECT count(*) FROM (SELECT s.season,s.id,sum(s.rushing_yards) AS yards FROM player_games s JOIN football_staging.game_players p ON p.game_id=s.serving_game_id AND p.player_id=s.id AND p.team_id=s.team_id WHERE s.season_type='REG' GROUP BY s.season,s.id) s JOIN football_analytics.player_metrics m ON m.season=s.season AND m.player_id=s.id AND m.season_type=2 AND m.category='rushing' AND m.key='rushingYards' WHERE s.yards IS DISTINCT FROM m.value;

-- statement
-- check: team_passing_source_reconciliation
SELECT count(*) FROM (SELECT s.season,stype(s.season_type) AS season_type,teamid(s.team) AS team_id,sum(s.passing_yards) AS yards FROM stats_team s JOIN games g ON g.game_id=s.game_id WHERE teamid(s.team) IS NOT NULL GROUP BY 1,2,3) s FULL OUTER JOIN (SELECT * FROM football_analytics.team_boxscore_metrics WHERE key='passingYards') m ON m.season=s.season AND m.season_type=s.season_type AND m.team_id=s.team_id WHERE s.yards IS DISTINCT FROM m.value;

-- statement
-- check: game_player_season_join
SELECT count(*) FROM football_staging.game_players p LEFT JOIN football_staging.games g ON g.id=p.game_id AND g.season=p.season AND g.season_type=p.season_type WHERE g.id IS NULL;

-- statement
-- check: game_player_dimension_join
SELECT count(*) FROM football_staging.game_players p LEFT JOIN football_analytics.players a ON a.id=p.player_id AND a.season=p.season WHERE a.id IS NULL;

-- statement
-- check: game_player_team_membership
SELECT count(*) FROM football_staging.game_players p JOIN football_staging.games g ON g.id=p.game_id WHERE p.team_id NOT IN (g.payload->>'homeTeam',g.payload->>'awayTeam');

-- statement
-- check: game_team_membership
SELECT count(*) FROM football_staging.game_teams p LEFT JOIN football_staging.games g ON g.id=p.game_id AND g.season=p.season AND g.season_type=p.season_type WHERE g.id IS NULL OR p.team_id NOT IN (g.payload->>'homeTeam',g.payload->>'awayTeam');

-- statement
-- check: player_team_join
SELECT count(*) FROM football_analytics.players p LEFT JOIN football_staging.teams t ON t.id=p.team_id AND t.season=p.season WHERE p.team_id IS NOT NULL AND t.id IS NULL;

-- statement
-- check: real_player_ids
SELECT count(*) FROM football_analytics.players WHERE NOT regexp_full_match(id,'(00-[0-9]{7}|espn-[0-9]{1,12}|pfr-[A-Za-z0-9]{1,20}|roster-[a-f0-9]{20})');

-- statement
-- check: real_game_ids
SELECT count(*) FROM football_staging.games WHERE NOT regexp_full_match(id,'[0-9]{4}_[0-9]{2}_[A-Z]{2,3}_[A-Z]{2,3}');

-- statement
-- check: team_colors
SELECT count(*) FROM football_staging.teams WHERE NOT starts_with(id,'historical-') AND NOT coalesce(regexp_full_match(payload->>'color','#[0-9A-Fa-f]{6}') AND regexp_full_match(payload->>'alternateColor','#[0-9A-Fa-f]{6}'),false);

-- statement
-- check: dataset_player_cap
SELECT count(*) FROM (SELECT season FROM football_analytics.players GROUP BY season HAVING count(*)>4000);

-- statement
-- check: dataset_team_cap
SELECT count(*) FROM (SELECT season FROM football_staging.teams GROUP BY season HAVING count(*)>64);

-- statement
-- check: dataset_game_cap
SELECT count(*) FROM (SELECT season FROM football_staging.games GROUP BY season HAVING count(*)>600);

-- statement
-- check: team_player_cap
SELECT count(*) FROM (SELECT season,team_id FROM football_analytics.players GROUP BY ALL HAVING count(*)>200);

-- statement
-- check: player_game_cap
SELECT count(*) FROM (SELECT season,player_id FROM football_staging.game_players GROUP BY ALL HAVING count(*)>40);

-- statement
-- check: metric_caps
SELECT count(*) FROM football_staging.game_players WHERE json_array_length(metrics)>200;

-- statement
-- check: unknown_rating_fantasy
SELECT count(*) FROM football_analytics.players WHERE (payload->>'rating') IS NOT NULL OR (payload->>'fantasyPoints') IS NOT NULL;

-- statement
-- check: unknown_stats_not_zero
SELECT count(*) FROM football_analytics.players p WHERE NOT EXISTS (SELECT 1 FROM football_analytics.player_metrics m WHERE m.player_id=p.id AND m.season=p.season AND m.season_type=2 AND m.key='passingYards') AND (p.payload->>'passingYards') IS NOT NULL;

-- statement
-- check: scheduled_scores_unknown
SELECT count(*) FROM football_staging.games WHERE NOT completed AND ((payload->>'homeScore') IS NOT NULL OR (payload->>'awayScore') IS NOT NULL);

-- statement
-- check: catalog_season_scope
SELECT count(*) FROM football_analytics.players WHERE season NOT IN (SELECT season FROM football_analytics.season_catalog);

-- statement
-- check: core_license_boundary
SELECT count(*) FROM nflverse_meta.serving_inputs WHERE license<>'CC-BY-4.0';

-- statement
-- check: regular_player_aggregate_reconciliation
SELECT count(*) FROM (SELECT season,player_id,sum(value) AS total FROM football_analytics.player_metrics WHERE season_type=2 AND key='passingYards' GROUP BY ALL) m JOIN football_analytics.players p ON p.id=m.player_id AND p.season=m.season WHERE try_cast(p.payload->>'passingYards' AS DOUBLE) IS DISTINCT FROM m.total;

-- statement
-- check: team_roster_cap
SELECT count(*) FROM (SELECT season,team_id FROM football_analytics.team_players GROUP BY ALL HAVING count(*)>200);

-- statement
-- check: player_alias_orphans
SELECT count(*) FROM football_analytics.player_aliases a WHERE NOT EXISTS(SELECT 1 FROM football_analytics.players p WHERE p.id=a.player_id);

-- statement
-- check: game_alias_orphans
SELECT count(*) FROM football_analytics.game_aliases a WHERE NOT EXISTS(SELECT 1 FROM football_staging.games g WHERE g.id=a.game_id);

-- statement
-- check: enrichment_orphans
SELECT count(*) FROM football_analytics.player_enrichment e LEFT JOIN football_analytics.players p ON p.id=e.player_id AND p.season=e.season WHERE p.id IS NULL;

-- statement
-- check: enrichment_finite
SELECT count(*) FROM football_analytics.player_enrichment e,json_each(e.metrics) j WHERE NOT coalesce(isfinite(try_cast(j.value->>'value' AS DOUBLE)),false);

-- statement
-- check: enrichment_metric_cap
SELECT count(*) FROM football_analytics.player_enrichment WHERE json_array_length(metrics)>200;

-- statement
-- check: enrichment_keys_unique
SELECT count(*) FROM (SELECT player_id,season,j.value->>'category',j.value->>'key' FROM football_analytics.player_enrichment,json_each(metrics) j GROUP BY ALL HAVING count(*)>1);

-- statement
-- check: summary_metric_cap
SELECT count(*) FROM football_analytics.players WHERE json_array_length(payload->'summaryMetrics')>10;

-- statement
-- check: team_summary_metric_cap
SELECT count(*) FROM football_analytics.team_players WHERE json_array_length(payload->'summaryMetrics')>10;

-- statement
-- check: master_state_season_scope
SELECT count(*) FROM nflverse_meta.biography_provenance b JOIN mapped_players p ON p.resolved_id=b.player_id AND p._asset_id=b.asset_id WHERE b.family='players' AND b.field IN('jersey','status','team_id') AND b.season<>p.last_season;

-- statement
-- check: roster_identity_accounting
SELECT count(*) FROM resolved_rosters r WHERE r.id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM football_analytics.players p WHERE p.id=r.id AND p.season=r.season);

-- statement
-- check: historical_game_coverage
SELECT count(*) FROM football_analytics.season_catalog s JOIN football_staging.coverage c USING(season) WHERE NOT s.has_schedule AND (c.status<>'unavailable' OR c.expected_games IS NOT NULL OR c.imported_games<>0);

-- statement
-- check: team_payload_identity
SELECT count(*) FROM football_analytics.team_players WHERE (payload->>'team') IS DISTINCT FROM team_id OR (payload->>'id') IS DISTINCT FROM player_id;

-- statement
-- check: snap_appearance_positive
SELECT count(*) FROM nflverse_meta.game_player_inputs i JOIN matched_snaps s ON s.game_id=i.game_id AND s.player_id=i.player_id AND s.team_id=i.team_id WHERE i.source_kind='snap_counts' AND coalesce(s.offense_snaps,0)=0 AND coalesce(s.defense_snaps,0)=0 AND coalesce(s.st_snaps,0)=0;

-- statement
-- check: wins_losses_ties
SELECT count(*) FROM football_analytics.team_metrics WHERE games<>wins+losses+ties;

-- statement
-- check: team_points_balance
SELECT count(*) FROM (SELECT season,season_type FROM football_analytics.team_metrics GROUP BY ALL HAVING sum(points_for)<>sum(points_against));

-- statement
-- check: team_stat_reconciliation:passingYards
SELECT count(*) FROM football_analytics.team_players p LEFT JOIN team_player_stats s USING(season,team_id,player_id) WHERE try_cast(p.payload->>'passingYards' AS DOUBLE) IS DISTINCT FROM s."passingYards";

-- statement
-- check: team_stat_reconciliation:passingTds
SELECT count(*) FROM football_analytics.team_players p LEFT JOIN team_player_stats s USING(season,team_id,player_id) WHERE try_cast(p.payload->>'passingTds' AS DOUBLE) IS DISTINCT FROM s."passingTds";

-- statement
-- check: team_stat_reconciliation:interceptions
SELECT count(*) FROM football_analytics.team_players p LEFT JOIN team_player_stats s USING(season,team_id,player_id) WHERE try_cast(p.payload->>'interceptions' AS DOUBLE) IS DISTINCT FROM s."interceptions";

-- statement
-- check: team_stat_reconciliation:rushingYards
SELECT count(*) FROM football_analytics.team_players p LEFT JOIN team_player_stats s USING(season,team_id,player_id) WHERE try_cast(p.payload->>'rushingYards' AS DOUBLE) IS DISTINCT FROM s."rushingYards";

-- statement
-- check: team_stat_reconciliation:rushingTds
SELECT count(*) FROM football_analytics.team_players p LEFT JOIN team_player_stats s USING(season,team_id,player_id) WHERE try_cast(p.payload->>'rushingTds' AS DOUBLE) IS DISTINCT FROM s."rushingTds";

-- statement
-- check: team_stat_reconciliation:receivingYards
SELECT count(*) FROM football_analytics.team_players p LEFT JOIN team_player_stats s USING(season,team_id,player_id) WHERE try_cast(p.payload->>'receivingYards' AS DOUBLE) IS DISTINCT FROM s."receivingYards";

-- statement
-- check: team_stat_reconciliation:receivingTds
SELECT count(*) FROM football_analytics.team_players p LEFT JOIN team_player_stats s USING(season,team_id,player_id) WHERE try_cast(p.payload->>'receivingTds' AS DOUBLE) IS DISTINCT FROM s."receivingTds";

-- statement
-- check: team_stat_reconciliation:receptions
SELECT count(*) FROM football_analytics.team_players p LEFT JOIN team_player_stats s USING(season,team_id,player_id) WHERE try_cast(p.payload->>'receptions' AS DOUBLE) IS DISTINCT FROM s."receptions";

-- statement
-- check: team_stat_reconciliation:targets
SELECT count(*) FROM football_analytics.team_players p LEFT JOIN team_player_stats s USING(season,team_id,player_id) WHERE try_cast(p.payload->>'targets' AS DOUBLE) IS DISTINCT FROM s."targets";
