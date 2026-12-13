"""Export the facts the film is built from, read from a running seeded API.

    python3 film/data/export_story.py [api-base]      (default http://127.0.0.1:8011)

Writes film/data/story.json. Every number the film shows comes from this file: station positions,
assigned-unit counts and condition (the same rule as dashboard/lib/map/stations.ts), the structure
fire and the units on it, and the understaffed unit the duty officer fixes.
"""
import json
import math
import sys
import urllib.request
from pathlib import Path

BASE = (sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8011").rstrip("/")
FIRE = "inc-02"  # Structure fire, 4500 Stringfellow Rd: the event the whole film follows.


def get(path):
    with urllib.request.urlopen(f"{BASE}{path}", timeout=20) as response:
        return json.load(response)


stations = get("/api/stations")
readiness = {unit["unit_id"]: unit for unit in get("/api/readiness/units")}
units = {unit["unit_id"]: unit for unit in get("/api/units")}
incidents = {incident["incident_id"]: incident for incident in get("/api/incidents?active_only=false")}
alerts = get("/api/alerts")

home = {unit_id: station["station_id"] for station in stations for unit_id in station["unit_ids"]}
rows = []
for station in stations:
    assigned = [readiness[unit_id] for unit_id in station["unit_ids"] if unit_id in readiness]
    attention = any(unit["is_understaffed"] or unit["readiness_score"] < 85 for unit in assigned)
    rows.append({
        "station_id": station["station_id"],
        "name": station["name"],
        "lon": station["longitude"],
        "lat": station["latitude"],
        "units": [unit["unit_name"] for unit in assigned],
        "condition": "offline" if not assigned else "attention" if attention else "normal",
    })

fire = incidents[FIRE]
fire_station = next(row for row in rows if row["station_id"] == fire["station_id"])


def km(a, b):
    # Equirectangular distance; good to a few metres at county scale.
    x = math.radians(b["lon"] - a["lon"]) * math.cos(math.radians((a["lat"] + b["lat"]) / 2))
    y = math.radians(b["lat"] - a["lat"])
    return 6371 * math.hypot(x, y)


# The fix: the open understaffing alert closest to the station the fire emptied that a duty officer can
# actually close. The API refuses crew for a unit in maintenance or out of service, and refuses a person
# who lacks any of the unit's required credentials; the story is held to the same rules.
people = get("/api/personnel")
by_station = {row["station_id"]: row for row in rows}


def recruits(unit):
    ready = [person for person in people if person.get("availability_status") in ("AVAILABLE", "ON_CALL")
             and not person.get("current_unit_id") and set(unit["required_certifications"]) <= set(person.get("certifications") or [])]
    return sorted(ready, key=lambda person: (person["station_id"] != unit["station_id"], person["personnel_id"]))


gaps = [alert for alert in alerts if alert["alert_type"] == "UNDERSTAFFED_UNIT" and alert["state"] == "OPEN"
        and units[alert["unit_id"]]["operational_status"] == "AVAILABLE" and recruits(units[alert["unit_id"]])]
gap = min(gaps, key=lambda alert: km(fire_station, by_station[alert["station_id"]]))
gap_unit = readiness[gap["unit_id"]]
recruit = recruits(units[gap["unit_id"]])[0]

story = {
    "source": f"{BASE} (seeded synthetic demo data)",
    "stations": rows,
    "fire": {
        "incident_id": fire["incident_id"],
        "title": fire["title"],
        "location": fire["display_location"],
        "lon": fire["longitude"],
        "lat": fire["latitude"],
        "station_id": fire["station_id"],
        "units": [
            {"unit_id": unit_id, "call_sign": units[unit_id]["unit_name"], "home": home.get(unit_id)}
            for unit_id in fire["assigned_unit_ids"]
        ],
        "commander": fire.get("commander"),
    },
    "gap": {
        "alert_id": gap["alert_id"],
        "message": gap["message"],
        "unit_id": gap["unit_id"],
        "call_sign": gap_unit["unit_name"],
        "station_id": gap["station_id"],
        "station_name": by_station[gap["station_id"]]["name"],
        "staff_present": gap["details"]["staff_present"],
        "staff_required": gap["details"]["staff_required"],
        "km_from_fire_station": round(km(fire_station, by_station[gap["station_id"]]), 1),
        "recruit": {"personnel_id": recruit["personnel_id"], "name": recruit["name"], "role": recruit["role"], "station_id": recruit["station_id"]},
    },
}
target = Path(__file__).with_name("story.json")
target.write_text(json.dumps(story, indent=1) + "\n")
print(f"wrote {target}: {len(rows)} stations, fire {fire['incident_id']} with {len(fire['assigned_unit_ids'])} units, fix {gap_unit['unit_name']} at {gap['station_id']}")
