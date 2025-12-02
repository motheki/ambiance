import duckdb
from datetime import datetime
from polars import DataFrame
from nflreadpy import (
    load_depth_charts,
    load_ff_opportunity,
    load_ff_rankings,
    load_participation,
    load_nextgen_stats,
    load_pfr_advstats,
    load_player_stats,
    load_ftn_charting,
    load_snap_counts,
)


def show_tables(table_list: list[str] | None = None) -> None:
    """
    Show  a given list of tables in the nfl database. Or all tables by default
    Input:
    table_list (optional list[str]) list of tables to show
    Output:
    N/A
    """
    with duckdb.connect(database="./data/nfl_data.db") as con:
        if not table_list:
            con.table(table_name="depth_charts").show()
            con.table(table_name="fantasy_opportunity").show()
            con.table(table_name="fantasy_rankings").show()
            con.table(table_name="participation").show()
            con.table(table_name="passing_stats").show()
            con.table(table_name="receiving_stats").show()
            con.table(table_name="rushing_stats").show()
            con.table(table_name="fantasy_charts").show()
            con.table(table_name="snap_counts").show()
            con.table(table_name="annual_receiving").show()
            con.table(table_name="annual_rushing").show()
            con.table(table_name="annual_passing").show()
            con.table(table_name="weekly_receiving").show()
            con.table(table_name="weekly_rushing").show()
            con.table(table_name="weekly_passing").show()
        else:
            for table in table_list:
                con.table(table_name=table).show()


def export_tables(table_list: list[str] | None = None) -> None:
    """
    Export  a given list of tables from the nfl database. Or all tables by default
    Input:
    table_list (optional list[str]) list of tables to export
    Output:
    N/A
    """
    with duckdb.connect(database="./data/nfl_data.db") as con:
        if not table_list:
            con.table(table_name="depth_charts").write_csv(
                file_name="./data/depth_charts.csv"
            )
            con.table(table_name="fantasy_opportunity").write_csv(
                file_name="./data/fantasy_charts.csv"
            )
            con.table(table_name="fantasy_rankings").write_csv(
                file_name="./data/fantasy_rankings.csv"
            )
            con.table(table_name="participation").write_csv(
                file_name="./data/participation.csv"
            )
            con.table(table_name="passing_stats").write_csv(
                file_name="./data/passing_stats.csv"
            )
            con.table(table_name="receiving_stats").write_csv(
                file_name="./data/receiving_stats.csv"
            )
            con.table(table_name="rushing_stats").write_csv(
                file_name="./data/rushing_stats.csv"
            )
            con.table(table_name="fantasy_charts").write_csv(
                file_name="./data/fantasy_charts.csv"
            )
            con.table(table_name="snap_counts").write_csv(
                file_name="./data/snap_counts.csv"
            )
            con.table(table_name="annual_receiving").write_csv(
                file_name="./data/annual_receiving.csv"
            )
            con.table(table_name="annual_rushing").write_csv(
                file_name="./data/annual_rushing.csv"
            )
            con.table(table_name="annual_passing").write_csv(
                file_name="./data/annual_passing.csv"
            )
            con.table(table_name="weekly_receiving").write_csv(
                file_name="./data/weekly_receiving.csv"
            )
            con.table(table_name="weekly_rushing").write_csv(
                file_name="./data/weekly_rushing.csv"
            )
            con.table(table_name="weekly_passing").write_csv(
                file_name="./data/weekly_passing.csv"
            )
        else:
            for table in table_list:
                con.table(table_name=table).write_csv(
                    file_name="./data/" + table + ".csv"
                )


def sync_nfl_data_db() -> None:
    """
    Create the NFL Database with the latest values
    """
    with duckdb.connect(database="./data/nfl_data.db") as con:
        depth_charts_frame: DataFrame = load_depth_charts(seasons=True)
        fantasy_opportunity_frame: DataFrame = load_ff_opportunity(
            seasons=True, stat_type="weekly", model_version="latest"
        )
        fantasy_rankings_frame: DataFrame = load_ff_rankings(type="all")
        participation_frame: DataFrame = load_participation(seasons=True)
        passing_stats_frame: DataFrame = load_nextgen_stats(
            stat_type="passing", seasons=True
        )
        receiving_stats_frame: DataFrame = load_nextgen_stats(
            stat_type="receiving", seasons=True
        )
        rushing_stats_frame: DataFrame = load_nextgen_stats(
            stat_type="rushing", seasons=True
        )
        fantasy_charts_frame: DataFrame = load_ftn_charting(seasons=True)
        snap_counts_frame: DataFrame = load_snap_counts(seasons=True)
        con.execute(
            query="""
                CREATE OR REPLACE TABLE depth_charts AS SELECT * FROM depth_charts_frame;
                CREATE OR REPLACE TABLE fantasy_opportunity AS SELECT * FROM fantasy_opportunity_frame;
                CREATE OR REPLACE TABLE fantasy_rankings AS SELECT * FROM fantasy_rankings_frame;
                CREATE OR REPLACE TABLE participation AS SELECT * FROM participation_frame;
                CREATE OR REPLACE TABLE passing_stats AS SELECT * FROM passing_stats_frame;
                CREATE OR REPLACE TABLE receiving_stats AS SELECT * FROM receiving_stats_frame;
                CREATE OR REPLACE TABLE rushing_stats AS SELECT * FROM rushing_stats_frame;
                CREATE OR REPLACE TABLE fantasy_charts AS SELECT * FROM fantasy_charts_frame;
                CREATE OR REPLACE TABLE snap_counts AS SELECT * FROM snap_counts_frame;
            """,
        )
    update_annual_receiving_table()
    update_annual_rushing_table()
    update_annual_passing_table()
    update_weekly_receiving_table()
    update_weekly_rushing_table()
    update_weekly_passing_table()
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
                ORDER BY yards DESC, receptions DESC, targets DESC, catch_percentage DESC, avg_yac DESC, avg_separation DESC, percent_share_of_intended_air_yards DESC, avg_cushion DESC, avg_expected_yac DESC, avg_yac_above_expectation DESC;
                DELETE FROM annual_receiving where season <> ?;
                """,
            parameters=[
                query_season,
            ],
        )


def update_annual_rushing_table(query_season: int = datetime.now().year) -> None:
    """
    Create a table of viable fantasy football running backs based on statistical performance for the current year
    """
    with duckdb.connect(database="./data/nfl_data.db") as con:
        con.execute(
            query="""
                CREATE OR REPLACE TABLE annual_rushing AS
                FROM rushing_stats
                ORDER BY avg_rush_yards DESC, rush_yards DESC, efficiency DESC, rush_attempts DESC, rush_touchdowns DESC, expected_rush_yards DESC, percent_attempts_gte_eight_defenders DESC, avg_time_to_los DESC, rush_yards_over_expected DESC, rush_yards_over_expected_per_att DESC, rush_pct_over_expected DESC;
                DELETE FROM annual_rushing where season <> ?;
                """,
            parameters=[
                query_season,
            ],
        )
        con.table(table_name="annual_rushing").show()


def update_weekly_receiving_table() -> None:
    """
    Create a table of viable fantasy football receivers based on statistical performance for the current week
    """
    with duckdb.connect(database="./data/nfl_data.db") as con:
        con.execute(
            query="""
                CREATE OR REPLACE TABLE weekly_receiving AS
                SELECT * FROM annual_receiving
                WHERE week = (SELECT MAX(week) FROM annual_receiving)
                ORDER BY yards DESC, receptions DESC, targets DESC, catch_percentage DESC, avg_yac DESC, avg_separation DESC, percent_share_of_intended_air_yards DESC, avg_cushion DESC, avg_expected_yac DESC, avg_yac_above_expectation DESC;
                """,
        )


def update_weekly_rushing_table() -> None:
    """
    Create a table of viable fantasy football running backs based on statistical performance for the current week
    """
    with duckdb.connect(database="./data/nfl_data.db") as con:
        con.execute(
            query="""
                CREATE OR REPLACE TABLE weekly_rushing AS
                SELECT * FROM annual_rushing
                WHERE week = (SELECT MAX(week) FROM annual_rushing)
                ORDER BY avg_rush_yards DESC, rush_yards DESC, efficiency DESC, rush_attempts DESC, rush_touchdowns DESC, expected_rush_yards DESC, percent_attempts_gte_eight_defenders DESC, avg_time_to_los DESC, rush_yards_over_expected DESC, rush_yards_over_expected_per_att DESC, rush_pct_over_expected DESC;
                """,
        )


def update_annual_passing_table(query_season: int = datetime.now().year) -> None:
    """
    Create a table of viable fantasy football quarterbacks based on statistical performance for the current year
    """
    with duckdb.connect(database="./data/nfl_data.db") as con:
        con.execute(
            query="""
                CREATE OR REPLACE TABLE annual_passing AS
                FROM passing_stats
                ORDER BY pass_yards DESC, completions DESC, attempts DESC, completion_percentage DESC, pass_touchdowns DESC, avg_air_distance DESC, avg_completed_air_yards DESC, avg_intended_air_yards DESC, aggressiveness DESC, avg_time_to_throw DESC;
                DELETE FROM annual_passing where season <> ?;
                """,
            parameters=[
                query_season,
            ],
        )


def update_weekly_passing_table() -> None:
    """
    Create a table of viable fantasy football quarterbacks based on statistical performance for the current week
    """
    with duckdb.connect(database="./data/nfl_data.db") as con:
        con.execute(
            query="""
                CREATE OR REPLACE TABLE weekly_passing AS
                SELECT * FROM annual_passing
                WHERE week = (SELECT MAX(week) FROM annual_passing)
                ORDER BY pass_yards DESC, completions DESC, attempts DESC, completion_percentage DESC, pass_touchdowns DESC, avg_air_distance DESC, avg_completed_air_yards DESC, avg_intended_air_yards DESC, aggressiveness DESC, avg_time_to_throw DESC;
                """,
        )


def test_fetch() -> None:
    """
    Test data fetching
    """
    passing_stats_frame_nextgen: DataFrame = load_nextgen_stats(
        seasons=True, stat_type="passing"
    )
    passing_stats_frame_pfr: DataFrame = load_pfr_advstats(
        seasons=True, stat_type="pass", summary_level="week"
    )
    player_stats_frame_nflverse: DataFrame = load_player_stats(
        seasons=True, summary_level="reg+post"
    )
    print("\nPassing Stats Nextgen\n")
    print(passing_stats_frame_nextgen)
    print(passing_stats_frame_nextgen.columns)
    print("\nPassing Stats PFR\n")
    print(passing_stats_frame_pfr)
    print(passing_stats_frame_pfr.columns)
    print("\nPlayer Stats Nflverse\n")
    print(player_stats_frame_nflverse)
    print(player_stats_frame_nflverse.columns)
