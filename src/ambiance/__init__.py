import duckdb
from datetime import datetime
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


def show_tables() -> None:
    """
    Show all tables in database
    """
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
        con.table(table_name="annual_receivers").show()
        print(con.table(table_name="rushing_stats").columns)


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
    show_tables()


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
                CREATE OR REPLACE TABLE snap_counts AS SELECT * FROM snap_counts_dataframe;
                """
        )
    show_tables()


def update_annual_receiving_table(query_season: int = datetime.now().year) -> None:
    """
    Create a table of viable fantasy football receivers based on statistical performance for the current year
    """
    with duckdb.connect(database="./data/nfl_data.db") as con:
        con.execute(
            query="""
                CREATE OR REPLACE TABLE annual_receiving AS
                FROM receiving_stats
                ORDER BY targets, percent_share_of_intended_air_yards, avg_cushion, avg_separation, catch_percentage, receptions, yards, avg_yac, avg_expected_yac, avg_yac_above_expectation;
                DELETE FROM annual_receiving where season <> ?;
                """,
            parameters=[
                query_season,
            ],
        )
        con.table(table_name="annual_receivers").show()


def update_annual_rushing_table(query_season: int = datetime.now().year) -> None:
    """
    Create a table of viable fantasy football running backs based on statistical performance for the current year
    """
    with duckdb.connect(database="./data/nfl_data.db") as con:
        con.execute(
            query="""
                CREATE OR REPLACE TABLE annual_rushing AS
                FROM rushing_stats
                DELETE FROM annual_rushing where season <> ?;
                """,
            parameters=[
                query_season,
            ],
        )
        con.table(table_name="annual_rushing").show()
