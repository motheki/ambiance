import duckdb
from polars import DataFrame
from nflreadpy import (
    load_depth_charts,
    load_ff_opportunity,
    load_ff_rankings,
    load_participation,
    load_nextgen_stats,
    load_ftn_charting,
    load_snap_counts,
)


def create_nfl_data_db() -> None:
    """
    Create the NFL Database with the latest values
    """
    with duckdb.connect(database="./data/nfl_data.db") as con:
        depth_charts_dataframe: DataFrame = load_depth_charts(seasons=True)
        fantasy_opportunity_dataframe: DataFrame = load_ff_opportunity(
            seasons=True, stat_type="weekly", model_version="latest"
        )
        fantasy_rankings_dataframe: DataFrame = load_ff_rankings(type="all")
        participation_dataframe: DataFrame = load_participation(seasons=True)
        passing_stats_dataframe: DataFrame = load_nextgen_stats(
            stat_type="passing", seasons=True
        )
        receiving_stats_dataframe: DataFrame = load_nextgen_stats(
            stat_type="receiving", seasons=True
        )
        rushing_stats_dataframe: DataFrame = load_nextgen_stats(
            stat_type="rushing", seasons=True
        )
        ftn_charting_dataframe: DataFrame = load_ftn_charting(seasons=True)
        snap_counts_dataframe: DataFrame = load_snap_counts(seasons=True)
        con.sql(
            query="""
                CREATE TABLE IF NOT EXISTS depth_charts AS SELECT * FROM depth_charts_dataframe;
                CREATE TABLE IF NOT EXISTS fantasy_opportunity AS SELECT * FROM fantasy_opportunity_dataframe;
                CREATE TABLE IF NOT EXISTS fantasy_rankings AS SELECT * FROM fantasy_rankings_dataframe;
                CREATE TABLE IF NOT EXISTS participation AS SELECT * FROM participation_dataframe;
                CREATE TABLE IF NOT EXISTS passing_stats AS SELECT * FROM passing_stats_dataframe;
                CREATE TABLE IF NOT EXISTS receiving_stats AS SELECT * FROM receiving_stats_dataframe;
                CREATE TABLE IF NOT EXISTS rushing_stats AS SELECT * FROM rushing_stats_dataframe;
                CREATE TABLE IF NOT EXISTS fantasy_charts AS SELECT * FROM ftn_charting_dataframe;
                CREATE TABLE IF NOT EXISTS snap_counts AS SELECT * FROM snap_counts_dataframe;;
                """
        )


def refresh_nfl_data_db() -> None:
    """
    Refresh all Data in the NFL Databse
    """
    with duckdb.connect(database="./data/nfl_data.db") as con:
        depth_charts_dataframe: DataFrame = load_depth_charts(seasons=True)
        fantasy_opportunity_dataframe: DataFrame = load_ff_opportunity(
            seasons=True, stat_type="weekly", model_version="latest"
        )
        fantasy_rankings_dataframe: DataFrame = load_ff_rankings(type="all")
        participation_dataframe: DataFrame = load_participation(seasons=True)
        passing_stats_dataframe: DataFrame = load_nextgen_stats(
            stat_type="passing", seasons=True
        )
        receiving_stats_dataframe: DataFrame = load_nextgen_stats(
            stat_type="receiving", seasons=True
        )
        rushing_stats_dataframe: DataFrame = load_nextgen_stats(
            stat_type="rushing", seasons=True
        )
        ftn_charting_dataframe: DataFrame = load_ftn_charting(seasons=True)
        snap_counts_dataframe: DataFrame = load_snap_counts(seasons=True)
        con.sql(
            query="""
                CREATE OR REPLACE TABLE depth_charts AS SELECT * FROM depth_charts_dataframe;
                CREATE OR REPLACE TABLE fantasy_opportunity AS SELECT * FROM fantasy_opportunity_dataframe;
                CREATE OR REPLACE TABLE fantasy_rankings AS SELECT * FROM fantasy_rankings_dataframe;
                CREATE OR REPLACE TABLE participation AS SELECT * FROM participation_dataframe;
                CREATE OR REPLACE TABLE passing_stats AS SELECT * FROM passing_stats_dataframe;
                CREATE OR REPLACE TABLE receiving_stats AS SELECT * FROM receiving_stats_dataframe;
                CREATE OR REPLACE TABLE rushing_stats AS SELECT * FROM rushing_stats_dataframe;
                CREATE OR REPLACE TABLE fantasy_charts AS SELECT * FROM ftn_charting_dataframe;
                CREATE OR REPLACE TABLE snap_counts AS SELECT * FROM snap_counts_dataframe;;
                """
        )


def show_tables() -> None:
    with duckdb.connect(database="./data/nfl_data.db") as con:
        con.table(table_name="depth_charts").show()
        con.table(table_name="fantasy_opportunity").show()
        con.table(table_name="fantasy_rankings").show()
        con.table(table_name="participation").show()
        con.table(table_name="passing_stats").show()
        con.table(table_name="receiving_stats").show()
        con.table(table_name="rushing_stats").show()
        con.table(table_name="fantasy_charts").show()
        con.table(table_name="snap_counts").show()
