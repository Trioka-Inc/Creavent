# Barangay boundaries

`barangays.geojson` holds the 182 barangays of Davao City, for the barangay lookup in `src/accounts/address-location.ts` (docs/event-shop/00-overview.md §4, 01-data-and-api.md §5.3). Each feature has:

- `psgc`: the barangay's 10-digit PSGC code, for example `1130700021`
- `name`: the barangay's name as PSA publishes it, for example `Buhangin` or `Barangay 1-A`
- `city`: `Davao City`

Coordinates are WGS84 longitude and latitude, 6 decimals.

## Source and licence

- **Boundaries:** National Mapping and Resource Information Authority (NAMRIA) and Philippine Statistics Authority (PSA), through OCHA's Philippines administrative boundaries (COD-AB, https://data.humdata.org/dataset/cod-ab-phl). Licence: [CC BY-IGO 3.0](https://creativecommons.org/licenses/by/3.0/igo/legalcode). Credit NAMRIA and PSA, through OCHA's COD-AB, wherever the boundaries are shown or republished.
- **Codes and names matched to PSA's PSGC** of the third quarter of 2026, by [faeldon/philippines-psgc-shapefiles](https://github.com/faeldon/philippines-psgc-shapefiles), release `v1.0.1` (2026-11-07), file `PH_Adm4_BgySubMuns.shp.zip` (SHA-256 `0c1627035e1bef618a7f57ca96bc93822710aef03aa0c273a922f3b7cd3b198a`). Its scripts are MIT; the boundaries keep their CC BY-IGO licence.
- **Generated:** 2026-11-29, with `build-barangays.sh` in this folder.

## How it was made

`build-barangays.sh` downloads the release file, checks its SHA-256, and runs [mapshaper](https://github.com/mbloch/mapshaper) 0.7.101 (run with `npx`, not a dependency of the app) to:

1. keep the 182 barangays of Davao City (`adm3_psgc` 1130700000) out of the country's 42,026;
2. simplify them with Douglas-Peucker at a 2 m interval, in the source's UTM 51N metres. No line moves more than 2 m, and an edge two barangays share stays shared. This takes the file from 68,217 points (1.5 MB) to 26,018 (593 KB);
3. reproject to WGS84 and keep only the three properties above.

To rebuild, or to take a later PSGC quarter, change the release and checksum at the top of the script and run `bash apps/api/data/build-barangays.sh`.

## Limits

- The boundaries are as accurate as NAMRIA's source lines plus the 2 m of simplification. A pin a few metres from a barangay line can land in the next barangay. The form says "Wrong barangay? Move the pin."
- A pin in the sea, on Samal, or anywhere outside these 182 barangays finds no barangay, and the API refuses it ("We deliver in Davao City only for now").
- Adding a city to `DELIVERY_AREA_CITIES` needs its barangays added to this file.
