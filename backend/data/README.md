# Data Notes

This folder is used for local runtime and import data.

What is small enough to commit:

- normalized import CSVs in `data/imports`
- raw quarterly PDF inputs in `data/raw` when they are small enough to keep in repo

What is intentionally not committed:

- full DuckDB database files
- SQLite runtime files
- full GTFS source folder

Reason:

- the GTFS payload in `data/London_gtfs` is about `1.68 GB`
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
npm run import:gtfs -- --path=./data/London_gtfs
```

To import the Route 55 baseline locally:

```bash
npm run import:route-performance -- --file=./data/imports/route-performance-route-55.csv
```
