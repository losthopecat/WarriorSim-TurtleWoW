#!/usr/bin/env python3
"""Export a Chronicle (chronicleclassic.com) raid log to files Claude Code can read.

    python3 chronicle_export.py https://octo.chronicleclassic.com/instances/<id>

Uses Chronicle's public API. Python 3.8+, standard library only.
Options: --class WARRIOR   class to export (default WARRIOR, use ALL for everyone)
         --out DIR         output folder (default chronicle_<id>)
"""
import argparse, csv, gzip, json, re, struct, sys, time
import urllib.error, urllib.request
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path

# Schema copied from api/chronicleproto/chronicle.proto in github.com/Emyrk/chronicle
# MESSAGES: field number -> (name, type, repeated)
ENUMS = {'AuraApplication': {0: 'ApplicationUnknown',
                     1: 'ApplicationGains',
                     2: 'ApplicationFades',
                     3: 'ApplicationRemoved'},
 'AuraState': {0: 'StateUnknown', 1: 'StateAdded', 2: 'StateRemoved', 3: 'StateModified'},
 'AuraTransition': {0: 'TransitionUnknown',
                    1: 'TransitionApplied',
                    2: 'TransitionRefreshed',
                    3: 'TransitionStackChanged',
                    4: 'TransitionRemoved'},
 'EvidenceConfidence': {0: 'ConfidenceUnknown',
                        1: 'ConfidenceDirect',
                        2: 'ConfidenceEffectDerived',
                        3: 'ConfidenceAmbiguous',
                        4: 'ConfidenceInferred'},
 'EvidenceKind': {0: 'EvidenceUnknown',
                  1: 'EvidenceDirectItem',
                  2: 'EvidenceCast',
                  3: 'EvidenceAura',
                  4: 'EvidenceHeal',
                  5: 'EvidenceResource',
                  6: 'EvidenceDamage',
                  7: 'EvidenceActiveAtPull',
                  8: 'EvidenceCooldown',
                  9: 'EvidencePreCombat'},
 'School': {0: 'Unknown',
            1: 'None',
            2: 'Physical',
            3: 'Holy',
            4: 'Fire',
            5: 'Nature',
            6: 'Frost',
            7: 'Shadow',
            8: 'Arcane'}}

MESSAGES = {'ActivityEntry': {1: ('guid', 'string', False), 2: ('eventType', 'string', False)},
 'Aura': {1: ('meta', 'EventMeta', False),
          2: ('target', 'string', False),
          3: ('spellName', 'string', False),
          4: ('currentAmount', 'int32', False),
          5: ('application', 'AuraApplication', False),
          6: ('state', 'AuraState', False),
          7: ('spellData', 'SpellData', False),
          8: ('isBuff', 'bool', False),
          9: ('caster', 'string', False),
          10: ('transition', 'AuraTransition', False)},
 'AuraCast': {1: ('meta', 'EventMeta', False),
              2: ('spell', 'SpellData', False),
              3: ('caster', 'string', False),
              4: ('target', 'string', False),
              5: ('effect', 'int32', False),
              6: ('amplitude', 'int32', False),
              7: ('effectMiscValue', 'int32', False),
              8: ('durationMS', 'int32', False),
              9: ('capStatus', 'int32', False),
              10: ('effectAuraName', 'int32', False)},
 'CombatantGearGem': {1: ('itemId', 'int32', False), 2: ('itemLevel', 'int32', False)},
 'CombatantGearSlot': {1: ('itemId', 'int32', False),
                       2: ('enchantId', 'int32', False),
                       3: ('temporaryEnchantId', 'int32', False),
                       4: ('gemEnchantIds', 'int32', True),
                       5: ('itemLevel', 'int32', False),
                       6: ('bonusIds', 'int32', True),
                       7: ('gems', 'CombatantGearGem', True)},
 'CombatantInfo': {1: ('meta', 'EventMeta', False),
                   2: ('guid', 'string', False),
                   3: ('name', 'string', False),
                   4: ('heroClass', 'string', False),
                   5: ('race', 'string', False),
                   6: ('gender', 'int32', False),
                   7: ('guildName', 'string', False),
                   8: ('gear', 'CombatantGearSlot', True),
                   9: ('talents', 'CombatantTalents', False),
                   10: ('v22', 'CombatantInfoV22', False),
                   11: ('inferred_specialization', 'InferredSpecialization', False)},
 'CombatantInfoV22': {1: ('teamId', 'int32', False),
                      2: ('strength', 'int32', False),
                      3: ('agility', 'int32', False),
                      4: ('stamina', 'int32', False),
                      5: ('intellect', 'int32', False),
                      6: ('dodge', 'int32', False),
                      7: ('parry', 'int32', False),
                      8: ('block', 'int32', False),
                      9: ('unknownStat', 'int32', False),
                      10: ('meleeCritRating', 'int32', False),
                      11: ('rangedCritRating', 'int32', False),
                      12: ('spellCritRating', 'int32', False),
                      13: ('speed', 'int32', False),
                      14: ('leech', 'int32', False),
                      15: ('meleeHasteRating', 'int32', False),
                      16: ('rangedHasteRating', 'int32', False),
                      17: ('spellHasteRating', 'int32', False),
                      18: ('avoidance', 'int32', False),
                      19: ('mastery', 'int32', False),
                      20: ('damageDoneVersatility', 'int32', False),
                      21: ('healingDoneVersatility', 'int32', False),
                      22: ('damageTakenVersatility', 'int32', False),
                      23: ('additionalUnknownStat', 'int32', False),
                      24: ('armor', 'int32', False),
                      25: ('specId', 'int32', False),
                      26: ('spirit', 'int32', False)},
 'CombatantTalents': {1: ('summary', 'int32', True), 2: ('trees', 'string', True)},
 'Consume': {1: ('meta', 'EventMeta', False),
             2: ('consumeId', 'string', False),
             3: ('evidenceId', 'string', False),
             4: ('player', 'string', False),
             5: ('itemId', 'int32', False),
             6: ('candidateItemIds', 'int32', True),
             7: ('spellData', 'SpellData', False),
             8: ('kind', 'EvidenceKind', False),
             9: ('confidence', 'EvidenceConfidence', False),
             10: ('consumedAtUnixMilli', 'int64', False),
             11: ('observedAtUnixMilli', 'int64', False),
             12: ('amount', 'int32', False),
             13: ('resourceType', 'string', False),
             14: ('isProjection', 'bool', False),
             15: ('itemName', 'string', False)},
 'Damage': {1: ('meta', 'EventMeta', False),
            3: ('caster', 'string', False),
            4: ('sourceName', 'string', False),
            5: ('target', 'string', False),
            6: ('hitType', 'uint32', False),
            7: ('amount', 'int32', False),
            8: ('school', 'School', False),
            9: ('tailers', 'Tailer', True),
            10: ('spellData', 'SpellData', False),
            11: ('overkill', 'int32', False),
            12: ('schools', 'School', True),
            13: ('unranked', 'int64', False)},
 'EventMeta': {1: ('index', 'int32', False),
               2: ('offsetMilli', 'int64', False),
               3: ('activity', 'ActivityEntry', True),
               4: ('is_synthetic', 'bool', False)},
 'ExtraAttack': {1: ('meta', 'EventMeta', False),
                 2: ('target', 'string', False),
                 3: ('amount', 'int32', False),
                 5: ('sourceName', 'string', False),
                 6: ('spellData', 'SpellData', False)},
 'Heal': {1: ('meta', 'EventMeta', False),
          3: ('caster', 'string', False),
          4: ('target', 'string', False),
          5: ('sourceName', 'string', False),
          6: ('amount', 'int32', False),
          7: ('hitType', 'uint32', False),
          8: ('spellData', 'SpellData', False),
          9: ('school', 'School', False),
          10: ('overheal', 'int32', False),
          11: ('absorbed', 'int32', False),
          12: ('schools', 'School', True)},
 'InferredSpecialization': {1: ('spec', 'string', False), 2: ('spell_id', 'int32', False)},
 'ResourceChange': {1: ('meta', 'EventMeta', False),
                    3: ('target', 'string', False),
                    4: ('amount', 'int32', False),
                    5: ('resourceType', 'string', False),
                    6: ('caster', 'string', False),
                    7: ('sourceName', 'string', False),
                    8: ('direction', 'string', False),
                    9: ('spellData', 'SpellData', False),
                    10: ('overResource', 'int32', False)},
 'Slain': {1: ('meta', 'EventMeta', False),
           2: ('target', 'string', False),
           3: ('caster', 'string', False),
           4: ('attribution', 'Damage', False)},
 'SpellData': {1: ('id', 'int32', False),
               2: ('name', 'string', False),
               3: ('attack_outcome', 'uint32', False)},
 'SpellFail': {1: ('meta', 'EventMeta', False),
               2: ('caster', 'string', False),
               3: ('spellData', 'SpellData', False),
               4: ('failedBySever', 'bool', False)},
 'SpellGo': {1: ('meta', 'EventMeta', False),
             2: ('itemID', 'int32', False),
             3: ('spellData', 'SpellData', False),
             4: ('caster', 'string', False),
             5: ('target', 'string', False),
             6: ('numHits', 'int32', False),
             7: ('numMisses', 'int32', False),
             8: ('corpseOwner', 'string', False)},
 'SpellStart': {1: ('meta', 'EventMeta', False),
                2: ('itemID', 'int32', False),
                3: ('spellData', 'SpellData', False),
                4: ('caster', 'string', False),
                5: ('target', 'string', False),
                6: ('castFlags', 'int32', False),
                7: ('castTimeMilli', 'int32', False),
                8: ('channelTimeMilli', 'int32', False),
                9: ('spellType', 'int32', False)},
 'Tailer': {1: ('amount', 'uint32', False), 2: ('hitType', 'uint32', False)}}

STREAMS = {
    "combatant_info": "CombatantInfo", "damage": "Damage", "spell_go": "SpellGo",
    "spell_start": "SpellStart", "spell_fail": "SpellFail", "aura": "Aura",
    "aura_cast": "AuraCast", "resource_change": "ResourceChange",
    "extra_attack": "ExtraAttack", "consume": "Consume", "slain": "Slain", "heal": "Heal",
}

HIT_FLAGS = {
    0x1: "OffHand", 0x2: "Hit", 0x4: "Crit", 0x8: "PartialResist", 0x10: "FullResist",
    0x20: "Miss", 0x40: "PartialAbsorb", 0x80: "FullAbsorb", 0x100: "Glancing",
    0x200: "Crushing", 0x400: "Evade", 0x800: "Dodge", 0x1000: "Parry", 0x2000: "Immune",
    0x4000: "Environment", 0x8000: "Deflect", 0x10000: "Interrupt", 0x20000: "PartialBlock",
    0x40000: "FullBlock", 0x80000: "Split", 0x100000: "Reflect", 0x200000: "Periodic",
    0x400000: "MainHand",
}


def varint(buf, i):
    value = shift = 0
    while True:
        b = buf[i]
        i += 1
        value |= (b & 0x7F) << shift
        if b < 0x80:
            return value, i
        shift += 7


def scalar(raw, typ):
    if typ in ENUMS:
        return ENUMS[typ].get(raw, raw)
    if typ == "bool":
        return bool(raw)
    if typ in ("int32", "int64") and raw >= 1 << 63:
        return raw - (1 << 64)
    return raw


def decode(buf, msg):
    """Decode one protobuf message. Fields left at their default (0, "") are absent."""
    out, fields, i, end = {}, MESSAGES[msg], 0, len(buf)
    while i < end:
        key, i = varint(buf, i)
        num, wire = key >> 3, key & 7
        if wire == 0:
            raw, i = varint(buf, i)
        elif wire == 1:
            raw, i = buf[i:i + 8], i + 8
        elif wire == 2:
            n, i = varint(buf, i)
            raw, i = buf[i:i + n], i + n
        elif wire == 5:
            raw, i = buf[i:i + 4], i + 4
        else:
            raise ValueError("unexpected wire type %d" % wire)
        if num not in fields:
            continue
        name, typ, repeated = fields[num]
        if typ in MESSAGES:
            val = decode(raw, typ)
        elif typ == "string":
            val = raw.decode("utf-8", "replace")
        elif typ == "double":
            val = struct.unpack("<d", raw)[0]
        elif wire == 2:  # packed repeated numbers
            val, j = [], 0
            while j < len(raw):
                x, j = varint(raw, j)
                val.append(scalar(x, typ))
            out.setdefault(name, []).extend(val)
            continue
        else:
            val = scalar(raw, typ)
        if repeated:
            out.setdefault(name, []).append(val)
        else:
            out[name] = val
    return out


def frames(blob, msg):
    data, i = gzip.decompress(blob), 0
    while i < len(data):
        n, i = varint(data, i)
        encounter, i = data[i:i + n].decode(), i + n
        first_ms, i = varint(data, i)
        count, i = varint(data, i)
        size, i = varint(data, i)
        end, events = i + size, []
        for _ in range(count):
            n, i = varint(data, i)
            events.append(decode(data[i:i + n], msg))
            i += n
        if i != end:
            raise ValueError("corrupt event stream")
        yield encounter, first_ms, events


def fetch(url):
    req = urllib.request.Request(url, headers={"User-Agent": "chronicle-export/1.0 (personal log analysis)"})
    for attempt in range(5):
        try:
            with urllib.request.urlopen(req, timeout=120) as r:
                time.sleep(1)  # the API allows about 60 requests a minute
                return r.read()
        except urllib.error.HTTPError as e:
            if e.code != 429 or attempt == 4:
                raise
            wait = e.headers.get("Retry-After", "")
            time.sleep(int(wait) if wait.isdigit() else 10)


def epoch_ms(iso):
    m = re.match(r"(\d+-\d+-\d+T\d+:\d+:\d+)(\.\d+)?(Z|[+-]\d\d:\d\d)$", iso)
    zone = "+00:00" if m.group(3) == "Z" else m.group(3)
    return datetime.fromisoformat(m.group(1) + zone).timestamp() * 1000 + float(m.group(2) or 0) * 1000


def hit_names(bits):
    return [name for bit, name in HIT_FLAGS.items() if bits & bit]


def write_csv(path, rows):
    if rows:
        with open(path, "w", newline="") as f:
            w = csv.DictWriter(f, fieldnames=list(rows[0]))
            w.writeheader()
            w.writerows(rows)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("url")
    ap.add_argument("--class", dest="cls", default="WARRIOR")
    ap.add_argument("--out")
    args = ap.parse_args()
    m = re.match(r"(https?://[^/]+)/instances/([^/?#]+)", args.url)
    if not m:
        sys.exit("Expected a URL like https://octo.chronicleclassic.com/instances/<id>")
    slug = m.group(2)
    api = "%s/api/external/v1/raidlogs/instances/%s" % (m.group(1), slug)
    out = Path(args.out or "chronicle_" + slug)
    (out / "raw").mkdir(parents=True, exist_ok=True)
    (out / "events").mkdir(exist_ok=True)

    def cached(name, url):
        path = out / "raw" / name
        if not path.exists():
            print("downloading", name)
            body = fetch(url)
            path.write_bytes(body)
        return path.read_bytes()

    instance = json.loads(cached("instance.json", api))
    records = json.loads(cached("ranking_records.json", api + "/ranking-records"))

    encounters = {e["id"]: e for e in instance["encounters"]}
    players = {g.upper(): p for g, p in instance["players"].items()}
    units = {g.upper(): u for g, u in (instance.get("units") or {}).items()}
    by_entry = instance.get("names_by_entry") or {}
    bosses = {h["id"].upper() for e in instance["encounters"] for h in e.get("hostiles") or [] if h.get("boss")}
    want = args.cls.upper()
    chosen = {g for g, p in players.items() if want == "ALL" or str(p["class"]).upper() == want}
    chosen |= {r["player_guid"].upper() for r in records if want == "ALL" or r["player_class"].upper() == want}
    if not chosen:
        sys.exit("No %s players in this raid" % want)

    def label(guid):
        g = guid.upper()
        if g in players:
            return players[g]["name"]
        u = units.get(g, {})
        return u.get("name") or by_entry.get(str(u.get("entry"))) or guid

    counts = Counter()
    abilities = defaultdict(Counter)
    totals = Counter()
    gear = defaultdict(list)

    for stream, msg in STREAMS.items():
        try:
            blob = cached(stream + ".pb.gz", "%s/events/%s" % (api, stream))
        except urllib.error.HTTPError as e:
            if e.code != 404:
                raise
            print("  (this log has no %s stream)" % stream)
            continue
        with open(out / "events" / (stream + ".jsonl"), "w") as f:
            for eid, first_ms, events in frames(blob, msg):
                enc = encounters.get(eid, {})
                start = epoch_ms(enc["start_time"]) if enc.get("start_time") else first_ms
                for ev in events:
                    who = [str(ev.get(k, "")).upper() for k in ("caster", "target", "player", "guid")]
                    boss_debuff = stream == "aura" and who[1] in bosses
                    if not (chosen & set(who) or boss_debuff):
                        continue
                    meta = ev.pop("meta", {})
                    row = {"encounter": enc.get("name", eid), "encounter_id": eid,
                           "t": round((first_ms + meta.get("offsetMilli", 0) - start) / 1000, 3)}
                    if meta.get("is_synthetic"):
                        row["synthetic"] = True
                    if "hitType" in ev:
                        ev["hit"] = hit_names(ev.pop("hitType"))
                    if stream == "damage" and who[0] in chosen and who[1] not in players:
                        spell = ev.get("spellData", {}).get("id", 0)
                        hand = "OH" if "OffHand" in ev.get("hit", []) else "MH" if "MainHand" in ev.get("hit", []) else ""
                        key = (eid, who[0], ev.get("sourceName", ""), spell, hand)
                        a, amount = abilities[key], ev.get("amount", 0)
                        a["events"] += 1
                        a["damage"] += amount
                        for h in ev.get("hit", []):
                            a[h] += 1
                        totals[eid, who[0]] += amount
                    if stream == "combatant_info":
                        snap = {k: v for k, v in ev.items() if k != "guid"}
                        known = gear[who[3]]
                        if not known or {k: v for k, v in known[-1].items() if k != "first_seen"} != snap:
                            known.append(dict(first_seen=row["encounter"], **snap))
                    for k in ("caster", "target", "player", "guid"):
                        if ev.get(k):
                            ev[k] = label(ev[k])
                    row.update(ev)
                    f.write(json.dumps(row) + "\n")
                    counts[stream] += 1

    write_csv(out / "dps_by_boss.csv", [{
        "player": r["player_name"], "spec": r["player_spec"], "role": r["player_role"],
        "encounter": r["encounter_name"], "duration_s": r["duration_secs"], "dps": round(r["dps"], 1),
        "damage": r["damage_done"], "damage_from_events": totals[r.get("encounter_id"), r["player_guid"].upper()],
        "alive_pct": round(r["alive_percentage"], 1), "deaths": r["player_deaths"],
        "parse": (r.get("dps_parse") or {}).get("display_score", ""),
    } for r in records if r["player_guid"].upper() in chosen])

    rows = []
    for (eid, guid, name, spell, hand), a in abilities.items():
        enc = encounters.get(eid, {})
        rows.append({"player": label(guid), "encounter": enc.get("name", eid), "encounter_id": eid,
                     "boss": enc.get("boss", ""), "ability": name, "spell_id": spell, "hand": hand,
                     "events": a["events"], "damage": a["damage"], "hit": a["Hit"], "crit": a["Crit"],
                     "glancing": a["Glancing"], "miss": a["Miss"], "dodge": a["Dodge"], "parry": a["Parry"],
                     "full_block": a["FullBlock"], "partial_block": a["PartialBlock"], "periodic": a["Periodic"]})
    rows.sort(key=lambda r: (r["player"], r["encounter"], r["encounter_id"], -r["damage"]))
    write_csv(out / "abilities.csv", rows)

    (out / "gear.json").write_text(json.dumps({label(g): v for g, v in gear.items()}, indent=1))
    (out / "encounters.json").write_text(json.dumps([
        {k: e.get(k) for k in ("id", "name", "boss", "kill_type", "start_time", "end_time", "ranking_window")}
        for e in instance["encounters"]], indent=1))
    (out / "README.md").write_text(README.format(url=args.url, cls=want, names=", ".join(sorted(map(label, chosen)))))
    print("\nExported %d players to %s/" % (len(chosen), out))
    for s, n in counts.items():
        print("  %-16s %7d events" % (s, n))


README = """# Chronicle raid export

Source: {url}
Class exported: {cls}. Players: {names}

- `dps_by_boss.csv`: Chronicle's own DPS per boss, plus `damage_from_events` (summed from the damage
  stream) as a cross-check. Explain any large gap before trusting ability breakdowns.
- `abilities.csv`: damage and hit table per player, encounter and ability. Flags can overlap.
- `gear.json`: item IDs, enchant IDs and talents, with a new entry each time a player's setup changed.
- `encounters.json`: every pull with start/end times.
- `events/*.jsonl`: one event per line; `t` is seconds from the encounter start. Only events involving
  the exported players, plus auras on bosses. Fields at their default value (0, false, "") are omitted.
- `raw/`: untouched API responses. Delete to download again.
"""

if __name__ == "__main__":
    main()
