A Python library for creating an NFL fantasy database from nflverse repositories. This is a
designed to provide easy access to NFL data with caching, progress tracking, and
modern Python conventions.

## Features

- Best Receiver Evaluation table
- Best Quarterback Evaluation table
- Fast data loading with Polars DataFrames
- Best Running Back Evaluation table
- Best Tight End Evaluation table

## Data Sources

nflreadpy downloads data from the following nflverse repositories:

- [nflverse-data](https://github.com/nflverse/nflverse-data) - Play-by-play, rosters, stats
- [dynastyprocess](https://github.com/dynastyprocess/data) - fantasy football data
- [ffopportunity](https://github.com/ffverse/ffopportunity) - expected yards and fantasy points

See the automation status page [here](https://nflreadr.nflverse.com/articles/nflverse_data_schedule.html)
for last update date/times for each release.
