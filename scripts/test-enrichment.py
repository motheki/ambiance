"""Offline source-model regression checks; no network or MotherDuck connection."""
import importlib.util
import json
from pathlib import Path
import sys
import tempfile
import hashlib
import unittest

import duckdb

sys.path.insert(0,str(Path(__file__).resolve().parent))
import nflverse_enrichment as e
spec=importlib.util.spec_from_file_location("nflverse_model",Path(__file__).with_name("model-nflverse.py"))
m=importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)


class EnrichmentTests(unittest.TestCase):
    def setUp(self):
        self.db=duckdb.connect(':memory:')

    def tearDown(self):
        self.db.close()

    def test_double_height_uses_integer_feet_and_bounded_inches(self):
        self.assertEqual(self.db.execute('SELECT '+e.height_sql('73.0')).fetchone()[0], '6\' 1"')
        self.assertEqual(self.db.execute('SELECT '+e.height_sql('73.333333')).fetchone()[0], '6\' 1.33"')
        self.assertIsNone(self.db.execute('SELECT '+e.height_sql('0.0')).fetchone()[0])

    def test_team_summaries_do_not_copy_full_season_totals(self):
        self.db.execute('CREATE SCHEMA football_staging; CREATE SCHEMA football_analytics')
        self.db.execute('CREATE TABLE football_staging.game_players(season INTEGER,season_type INTEGER,player_id VARCHAR,team_id VARCHAR,metrics JSON)')
        self.db.execute('CREATE TABLE football_analytics.players(season INTEGER,id VARCHAR,payload JSON)')
        self.db.execute('CREATE TABLE football_analytics.team_players(season INTEGER,team_id VARCHAR,player_id VARCHAR,payload JSON)')
        self.db.execute("INSERT INTO football_analytics.players VALUES(2026,'p','{}')")
        for team,value in [('a',3),('b',7)]:
            metrics=json.dumps([{'category':'defensive','key':'soloTackles','label':'Solo tackles','value':value,'displayValue':str(value)}])
            self.db.execute('INSERT INTO football_staging.game_players VALUES(2026,2,?,?,?)',['p',team,metrics])
            self.db.execute("INSERT INTO football_analytics.team_players VALUES(2026,?,'p','{}')",[team])
        e.summaries(self.db)
        full=json.loads(self.db.execute('SELECT payload FROM football_analytics.players').fetchone()[0])
        self.assertEqual(full['summaryMetrics'][0]['value'],10)
        rows=self.db.execute('SELECT team_id,payload FROM football_analytics.team_players ORDER BY team_id').fetchall()
        self.assertEqual([json.loads(row[1])['summaryMetrics'][0]['value'] for row in rows],[3,7])

    def test_fraction_percentages_scale_only_documented_columns(self):
        self.db.execute('CREATE SCHEMA nflverse_meta')
        self.db.execute('CREATE TABLE nflverse_meta.metric_definitions(category VARCHAR,key VARCHAR,label VARCHAR,source_column VARCHAR,unit_transform VARCHAR,aggregation VARCHAR)')
        self.db.execute('CREATE TABLE enrichment_observations(player_id VARCHAR,season INTEGER,category VARCHAR,key VARCHAR,label VARCHAR,value DOUBLE,asset_id VARCHAR,priority INTEGER)')
        self.db.execute("CREATE TABLE source AS SELECT 'p' id,2026 season,0.25::DOUBLE rush_pct_over_expected,25.0::DOUBLE aggressiveness,'asset' _asset_id")
        e.add_metric_rows(self.db,'source','ngs_rushing',{'rush_pct_over_expected':'Success (%)'},identity='id')
        e.add_metric_rows(self.db,'source','ngs_passing',{'aggressiveness':'Aggressiveness percentage'},identity='id')
        self.assertEqual([r[0] for r in self.db.execute('SELECT value FROM enrichment_observations ORDER BY category').fetchall()],[25,25])

    def test_postseason_snaps_are_appearances_but_zero_rows_are_not(self):
        self.db.execute("CREATE SCHEMA football_staging; CREATE SCHEMA nflverse_meta")
        self.db.execute("CREATE MACRO canonical(g,e,p) AS p; CREATE MACRO teamid(t) AS t; CREATE MACRO stype(t) AS CASE WHEN t='REG' THEN 2 ELSE 3 END")
        self.db.execute("CREATE TABLE snap_counts(game_id VARCHAR,season INTEGER,game_type VARCHAR,pfr_player_id VARCHAR,team VARCHAR,offense_snaps DOUBLE,defense_snaps DOUBLE,st_snaps DOUBLE,_asset_id VARCHAR)")
        self.db.execute("CREATE TABLE games(id VARCHAR,home_id VARCHAR,away_id VARCHAR)")
        self.db.execute("CREATE TABLE football_staging.players(id VARCHAR,season INTEGER,payload JSON)")
        self.db.execute("CREATE TABLE football_staging.game_players(game_id VARCHAR,season INTEGER,season_type INTEGER,player_id VARCHAR,team_id VARCHAR,payload JSON,metrics JSON)")
        self.db.execute("INSERT INTO football_staging.players VALUES('p',2026,'{}')")
        for code in ['WC','DIV','CON','SB']:
            self.db.execute("INSERT INTO games VALUES(?,'a','b')",[code])
            self.db.execute("INSERT INTO snap_counts VALUES(?,2026,?,'p','a',10,0,0,'asset')",[code,code])
        self.db.execute("INSERT INTO games VALUES('zero','a','b')")
        self.db.execute("INSERT INTO snap_counts VALUES('zero',2026,'REG','p','a',0,0,0,'asset')")
        e.add_snaps(self.db)
        self.assertEqual(self.db.execute("SELECT count(*),min(season_type),max(season_type) FROM football_staging.game_players").fetchone(),(4,3,3))

    def test_master_current_state_is_not_backfilled_into_prior_seasons(self):
        query="SELECT s.season,"+e.master_season_sql("p.jersey")+","+e.master_season_sql("p.status")+" FROM (VALUES(2025),(2026)) s(season) CROSS JOIN (VALUES(2026,11,'ACT')) p(last_season,jersey,status) ORDER BY s.season"
        self.assertEqual(self.db.execute(query).fetchall(),[(2025,None,None),(2026,11,'ACT')])

    def test_raw_lineage_and_fingerprints_are_portable(self):
        with tempfile.TemporaryDirectory() as directory:
            root=Path(directory).resolve()
            (root/'metadata').mkdir()
            data=root/'parquet'/'players.parquet'
            data.parent.mkdir()
            self.db.execute("COPY (SELECT 1 AS id) TO "+m.q(data)+" (FORMAT PARQUET)")
            digest=hashlib.sha256(data.read_bytes()).hexdigest()
            record={'id':'asset','repository':'nflverse-data','family':'players','name':'players.parquet',
                    'rows':1,'license':{'id':'CC-BY-4.0'},'url':'https://example.org/players.parquet',
                    'retrievals':[{'retrieved_at':'2026-10-31T00:00:00+00:00'}],
                    'outputs':[{'path':'parquet/players.parquet','rows':1,'bytes':data.stat().st_size,'sha256':digest}]}
            m.land_raw(self.db,[record],root,{})
            self.assertEqual(self.db.execute('SELECT _source_path FROM nflverse_raw.nflverse_data__players__players').fetchone()[0], 'parquet/players.parquet')
            self.assertEqual(self.db.execute('SELECT path FROM nflverse_meta.files').fetchone()[0], 'parquet/players.parquet')
            original=m.raw_table_fingerprints([record])
            changed={**record,'outputs':[{**record['outputs'][0],'sha256':'different'}]}
            self.assertNotEqual(original,m.raw_table_fingerprints([changed]))


if __name__=='__main__':
    unittest.main()
