#!/usr/bin/env python3
"""Generate the synthetic sample data the dashboard falls back to.

The numbers here are invented. They are shaped like EIA balancing-authority
data so the charts are meaningful to look at, but they are NOT real EIA
values and the region codes are deliberately fictional (DEMO-*).

Run from this directory:

    python3 generate_sample_data.py

Replace these files with a real export from the Gold layer by writing the
same five datasets into ../ (see ../README.md).
"""

import json
import math
import random
from datetime import datetime, timedelta, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent

DAYS = 14
HOURS = DAYS * 24
END = datetime(2026, 8, 29, 0, 0, tzinfo=timezone.utc)
START = END - timedelta(hours=HOURS)

# scale = typical demand, bias = systematic forecast error, noise = volatility
REGIONS = [
    {
        "respondent": "DEMO-E",
        "respondent_name": "Demo East Balancing Authority",
        "scale": 61_000,
        "bias": 0.012,
        "noise": 0.018,
        "peak_hour": 19,
    },
    {
        "respondent": "DEMO-W",
        "respondent_name": "Demo West Balancing Authority",
        "scale": 24_500,
        "bias": -0.028,
        "noise": 0.045,
        "peak_hour": 17,
    },
    {
        "respondent": "DEMO-S",
        "respondent_name": "Demo South Balancing Authority",
        "scale": 8_900,
        "bias": 0.004,
        "noise": 0.026,
        "peak_hour": 15,
    },
]

GENERATED_AT = datetime(2026, 8, 29, 12, 0, tzinfo=timezone.utc)

NOTE = (
    "Synthetic demonstration data. Shaped like EIA balancing-authority "
    "output but invented; region codes are fictional."
)


def daily_shape(hour, peak_hour):
    """Two-humped load curve: morning ramp and a larger evening peak."""
    evening = math.exp(-((hour - peak_hour) ** 2) / 12.0)
    morning = 0.55 * math.exp(-((hour - 8) ** 2) / 10.0)
    overnight = 0.62

    return overnight + 0.38 * evening + 0.16 * morning


def build():
    rng = random.Random(20260829)

    hourly = []
    balance = []

    for region in REGIONS:
        for step in range(HOURS):
            period = START + timedelta(hours=step)
            day_index = step // 24

            seasonal = 1 + 0.05 * math.sin(day_index / 4.0)
            weekend = 0.93 if period.weekday() >= 5 else 1.0
            shape = daily_shape(period.hour, region["peak_hour"])

            demand = region["scale"] * shape * seasonal * weekend
            demand *= 1 + rng.gauss(0, region["noise"] / 2)
            demand = round(demand, 1)

            forecast = demand * (1 - region["bias"])
            forecast *= 1 + rng.gauss(0, region["noise"])
            forecast = round(forecast, 1)

            # A few hours the "source" never published, so the dashboard has
            # to render gaps rather than zeros.
            missing_generation = step % 97 == 0
            generation = (
                None
                if missing_generation
                else round(demand * (1 + rng.gauss(0.02, 0.05)), 1)
            )
            interchange = (
                None
                if generation is None
                else round(generation - demand + rng.gauss(0, demand * 0.004), 1)
            )
            difference = (
                None if generation is None else round(generation - demand, 1)
            )

            stamp = period.strftime("%Y-%m-%dT%H:%M:%SZ")

            hourly.append(
                {
                    "period": stamp,
                    "respondent": region["respondent"],
                    "demand_mwh": demand,
                    "forecast_demand_mwh": forecast,
                }
            )
            balance.append(
                {
                    "period": stamp,
                    "respondent": region["respondent"],
                    "demand_mwh": demand,
                    "net_generation_mwh": generation,
                    "total_interchange_mwh": interchange,
                    "generation_minus_demand_mwh": difference,
                }
            )

    daily = []
    performance = []

    for region in REGIONS:
        code = region["respondent"]
        rows = [row for row in hourly if row["respondent"] == code]

        for day_index in range(DAYS):
            day_rows = rows[day_index * 24:(day_index + 1) * 24]
            date = (START + timedelta(days=day_index)).date().isoformat()

            demands = [row["demand_mwh"] for row in day_rows]
            errors = [
                row["demand_mwh"] - row["forecast_demand_mwh"]
                for row in day_rows
            ]

            mean = sum(demands) / len(demands)
            variance = sum((d - mean) ** 2 for d in demands) / (
                len(demands) - 1
            )

            daily.append(
                {
                    "date": date,
                    "respondent": code,
                    "respondent_name": region["respondent_name"],
                    "avg_demand_mwh": round(mean, 1),
                    "peak_demand_mwh": round(max(demands), 1),
                    "min_demand_mwh": round(min(demands), 1),
                    "demand_stddev_mwh": round(math.sqrt(variance), 1),
                    "observation_count": len(day_rows),
                }
            )

            abs_errors = [abs(e) for e in errors]
            pct_errors = [
                abs(e) / row["demand_mwh"]
                for e, row in zip(errors, day_rows)
                if row["demand_mwh"]
            ]

            performance.append(
                {
                    "date": date,
                    "respondent": code,
                    "respondent_name": region["respondent_name"],
                    "mae_mwh": round(sum(abs_errors) / len(abs_errors), 1),
                    "rmse_mwh": round(
                        math.sqrt(sum(e * e for e in errors) / len(errors)), 1
                    ),
                    "mape_pct": round(
                        100 * sum(pct_errors) / len(pct_errors), 3
                    ),
                    "forecast_bias_mwh": round(
                        sum(errors) / len(errors), 1
                    ),
                    "max_abs_error_mwh": round(max(abs_errors), 1),
                    "observation_count": len(day_rows),
                }
            )

    summary = []

    for region in REGIONS:
        code = region["respondent"]
        last_hour = [
            row for row in balance if row["respondent"] == code
        ][-1]
        last_demand = [
            row for row in hourly if row["respondent"] == code
        ][-1]
        recent = [
            row for row in performance if row["respondent"] == code
        ][-7:]
        weight = sum(row["observation_count"] for row in recent)

        summary.append(
            {
                "respondent": code,
                "respondent_name": region["respondent_name"],
                "latest_period": last_hour["period"],
                "latest_demand_mwh": last_hour["demand_mwh"],
                "latest_forecast_demand_mwh": last_demand[
                    "forecast_demand_mwh"
                ],
                "latest_net_generation_mwh": last_hour["net_generation_mwh"],
                "latest_total_interchange_mwh": last_hour[
                    "total_interchange_mwh"
                ],
                "recent_forecast_mape_pct": round(
                    sum(
                        row["mape_pct"] * row["observation_count"]
                        for row in recent
                    )
                    / weight,
                    3,
                ),
                "recent_forecast_bias_mwh": round(
                    sum(
                        row["forecast_bias_mwh"] * row["observation_count"]
                        for row in recent
                    )
                    / weight,
                    1,
                ),
            }
        )

    return {
        "regional_summary": summary,
        "demand_daily": daily,
        "demand_hourly": hourly,
        "forecast_performance": performance,
        "grid_balance": balance,
    }


def write(datasets):
    for name, rows in datasets.items():
        payload = {
            "meta": {
                "dataset": name,
                "source": "sample",
                "generated_at": GENERATED_AT.strftime("%Y-%m-%dT%H:%M:%SZ"),
                "units": "MWh unless the field name says otherwise",
                "row_count": len(rows),
                "note": NOTE,
            },
            "rows": rows,
        }

        path = HERE / f"{name}.json"
        path.write_text(json.dumps(payload, separators=(",", ":")) + "\n")
        print(f"wrote {path.name}: {len(rows)} rows")


if __name__ == "__main__":
    write(build())
