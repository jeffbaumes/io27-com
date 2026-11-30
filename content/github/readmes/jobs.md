# Job Outlook Explorer

Interactive visualization of U.S. Bureau of Labor Statistics occupational projections data (2024-2034).

**Live demo:** https://[username].github.io/jobs/

## Data Sources

All data comes from the U.S. Bureau of Labor Statistics (BLS):

### 1. Employment Projections (occupation.xlsx)
- **Source:** [BLS Employment Projections - Occupational Data](https://www.bls.gov/emp/data/occupational-data.htm)
- **Direct download:** Look for "Occupational projections and worker characteristics" Excel file
- **Contains:** Occupation names, employment figures, growth projections, education requirements, median wages

### 2. OOH URL Crosswalk (ooh_crosswalk.xlsx)
- **Source:** [O*NET Crosswalks](https://www.onetcenter.org/crosswalks.html)
- **Direct download:** [Occupation_Handbook_to_ONET-SOC.xlsx](https://www.onetcenter.org/crosswalks/ooh/Occupation_Handbook_to_ONET-SOC.xlsx)
- **Contains:** Mapping from SOC codes to Occupational Outlook Handbook page URLs

### 3. Occupational Employment and Wage Statistics (oesm24nat.zip)
- **Source:** [BLS OEWS Tables](https://www.bls.gov/oes/tables.htm)
- **Direct download:** Look for "National" data under "All data" section
- **Contains:** Detailed wage data including hourly wages (used to fill in missing annual wage data)

## Regenerating the Data

1. Download the three source files listed above
2. Place them in this directory
3. Run:
   ```bash
   python3 occupations.py
   ```

This will generate `occupations.csv` with the processed data.

## Files

- `index.html` - Interactive visualization using [Observable Plot](https://observablehq.com/plot/)
- `occupations.py` - Python script to process raw BLS data into CSV
- `occupations.csv` - Processed data (832 occupations)

## License

BLS data is in the public domain. This visualization code is provided as-is.
