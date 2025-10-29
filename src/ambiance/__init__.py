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
        else:
            for x in table_list:
                con.table(table_name=x).show()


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
        else:
            for x in table_list:
                con.table(table_name=x).write_csv(file_name="./data/" + x + ".csv")


def create_nfl_data_db() -> None:
    """
    Create the NFL Database with the latest values
    """
    update_base_table(
        table_name="depth_charts", intercepted_frame=load_depth_charts(seasons=True)
    )
    update_base_table(
        table_name="fantasy_opportunity",
        intercepted_frame=load_ff_opportunity(
            seasons=True, stat_type="weekly", model_version="latest"
        ),
    )
    update_base_table(
        table_name="fantasy_rankings", intercepted_frame=load_ff_rankings(type="all")
    )
    update_base_table(
        table_name="participation", intercepted_frame=load_participation(seasons=True)
    )
    update_base_table(
        table_name="passing_stats",
        intercepted_frame=load_nextgen_stats(stat_type="passing", seasons=True),
    )
    update_base_table(
        table_name="receiving_stats",
        intercepted_frame=load_nextgen_stats(stat_type="receiving", seasons=True),
    )
    update_base_table(
        table_name="rushing_stats",
        intercepted_frame=load_nextgen_stats(stat_type="rushing", seasons=True),
    )
    update_base_table(
        table_name="fantasy_charts",
        intercepted_frame=load_ftn_charting(seasons=True),
    )
    update_base_table(
        table_name="snap_counts", intercepted_frame=load_snap_counts(seasons=True)
    )
    update_annual_receiving_table()
    update_annual_rushing_table()
    show_tables()


def sync_nfl_data_db() -> None:
    """
    Create the NFL Database with the latest values
    """
    update_base_table(
        table_name="depth_charts", intercepted_frame=load_depth_charts(seasons=True)
    )
    update_base_table(
        table_name="fantasy_opportunity",
        intercepted_frame=load_ff_opportunity(
            seasons=True, stat_type="weekly", model_version="latest"
        ),
    )
    update_base_table(
        table_name="fantasy_rankings",
        intercepted_frame=load_ff_rankings(type="all"),
        refresh_table=True,
    )
    update_base_table(
        table_name="participation",
        intercepted_frame=load_participation(seasons=True),
        refresh_table=True,
    )
    update_base_table(
        table_name="passing_stats",
        intercepted_frame=load_nextgen_stats(stat_type="passing", seasons=True),
        refresh_table=True,
    )
    update_base_table(
        table_name="receiving_stats",
        intercepted_frame=load_nextgen_stats(stat_type="receiving", seasons=True),
        refresh_table=True,
    )
    update_base_table(
        table_name="rushing_stats",
        intercepted_frame=load_nextgen_stats(stat_type="rushing", seasons=True),
        refresh_table=True,
    )
    update_base_table(
        table_name="fantasy_charts",
        intercepted_frame=load_ftn_charting(seasons=True),
        refresh_table=True,
    )
    update_base_table(
        table_name="snap_counts",
        intercepted_frame=load_snap_counts(seasons=True),
        refresh_table=True,
    )
    update_annual_receiving_table()
    update_annual_rushing_table()
    show_tables()


def update_base_table(
    table_name: str, intercepted_frame: DataFrame, refresh_table: bool = False
) -> None:
    with duckdb.connect(database="./data/nfl_data.db") as con:
        if refresh_table:
            con.execute(
                query="""
                    CREATE OR REPLACE TABLE ? AS SELECT * FROM intercepted_frame;
                """,
                parameters=[
                    table_name,
                ],
            )
        else:
            con.execute(
                query="""
                    CREATE TABLE IF NOT EXISTS ? AS SELECT * FROM intercepted_frame;
                """,
                parameters=[
                    table_name,
                ],
            )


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
        con.table(table_name="annual_receiving").show()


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
