# Data Notes

This folder is used for local runtime and import data.

What is small enough to commit:

- normalized import CSVs in `data/imports`
- raw quarterly PDF inputs in `data/raw` when they are small enough to keep in repo
- a tiny raw route sample if we only keep a few validation PDFs

What is intentionally not committed:

- full DuckDB database files
- SQLite runtime files
- full GTFS source folder
- the full route PDF corpus when it is only being used as a local source set

Reason:

- the GTFS payload in `data/itm_london_gtfs` is about `1.5 GB`
- the generated DuckDB file is also large
- pushing those directly to GitHub in a normal repo is not practical

Local datasets currently used:

- `data/imports/route-performance-route-55.csv`
- `data/imports/route-performance-sample.csv`
- `data/imports/route-performance-routes.csv` generated from downloaded route-specific PDFs
- `data/imports/delay-sample.csv`
- `data/London_gtfs/` local-only GTFS source
- `data/pulseops.duckdb` local-only DuckDB database
- `data/raw/current-quarter.pdf` quarterly QSI report imported into `qsi_current_quarter`
- `data/raw/routes/` route-specific `performance-route-<route>.pdf` files downloaded from TfL

## What Should Travel With The Repo

Safe to keep in Git:

- normalized CSVs in `data/imports/`
- `data/raw/current-quarter.pdf`
- a very small raw route validation set if needed, for example:
  - `performance-route-55.pdf`
  - `performance-route-N55.pdf`
  - `performance-route-SL1.pdf`
  - `performance-route-390.pdf`

Not recommended for normal Git history:

- `data/itm_london_gtfs/`
- `data/pulseops.duckdb`
- `data/app.db`
- the full `data/raw/routes/` corpus if it grows beyond a lightweight sample

## Recommended Rebuild Strategy

Use the repo to keep:

- normalized route-performance CSVs
- the README instructions
- optionally the current-quarter PDF
- optionally a tiny 3-5 route raw PDF sample for parser validation

Rebuild locally:

- full GTFS import source
- full route PDF corpus
- DuckDB database
- SQLite runtime database

## How To Get The GTFS Source

Get the GTFS data from the Bus Open Data Service `All Timetables Data` page.

Link:

- `https://data.bus-data.dft.gov.uk/timetable/download/`

What to click:

1. Scroll to `Download regional and national data sets in GTFS format`
2. Click `London - Download timetables data in GTFS format`

After downloading:

1. extract the archive into `data/itm_london_gtfs/`, or keep it as a zip
2. import it with:

```bash
npm run import:gtfs -- --path=./data/itm_london_gtfs
```

Or import directly from the downloaded zip:

```bash
npm run import:gtfs -- --path=./path/to/downloaded-london-gtfs.zip
```

## Recreate The Exact Working Route Sample

To recreate the small raw route set used for validation:

```bash
npm run download:route-performance -- --routes=55,N55,SL1,390
```

That gives you these four tiny route PDFs locally:

- `data/raw/routes/performance-route-55.pdf`
- `data/raw/routes/performance-route-N55.pdf`
- `data/raw/routes/performance-route-SL1.pdf`
- `data/raw/routes/performance-route-390.pdf`

To normalize only that sample:

```bash
mkdir -p /tmp/route-sample
cp data/raw/routes/performance-route-55.pdf /tmp/route-sample/
cp data/raw/routes/performance-route-N55.pdf /tmp/route-sample/
cp data/raw/routes/performance-route-SL1.pdf /tmp/route-sample/
cp data/raw/routes/performance-route-390.pdf /tmp/route-sample/
npm run normalize:route-performance -- --input=/tmp/route-sample --out=./data/imports/route-performance-routes.csv
```

If you want one portable local archive of just those four raw PDFs:

```bash
zip -j ./data/raw/route-sample-pdfs.zip \
  ./data/raw/routes/performance-route-55.pdf \
  ./data/raw/routes/performance-route-N55.pdf \
  ./data/raw/routes/performance-route-SL1.pdf \
  ./data/raw/routes/performance-route-390.pdf
```

That zip is suitable as a small handoff artifact, but the full route corpus should still stay local.

To download route-specific performance PDFs locally:

```bash
npm run download:route-performance
```

To normalize route-specific performance PDFs locally:

```bash
npm run normalize:route-performance -- --input=./data/raw/routes --out=./data/imports/route-performance-routes.csv
```

To import the quarterly QSI report locally:

```bash
npm run import:qsi-current-quarter -- --file=./data/raw/current-quarter.pdf
```

To re-import GTFS locally:

```bash
npm run import:gtfs -- --path=./data/itm_london_gtfs
```

To import the Route 55 baseline locally:

```bash
npm run import:route-performance -- --file=./data/imports/route-performance-route-55.csv
```
