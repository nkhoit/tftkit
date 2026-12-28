#!/usr/bin/env python3
"""Build Set 19 Trait Explorer data from cached Riot and cross-check sources."""

import datetime
import html
import json
import os
import re
import tempfile
import time
import urllib.request
from collections import Counter, defaultdict
from pathlib import Path

from sets import set19 as CONFIG

HERE = Path(__file__).resolve().parent
CACHE = Path(os.environ.get("TMPDIR") or tempfile.gettempdir()) / "tft19-cache"
DEFAULT_OUT = HERE / "web" / "traits" / "sets" / "19" / "data.json"


def _timestamp():
    return datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds")


def _get_cached(name, url):
    """Fetch one URL at most once per cache key and preserve its fetch timestamp."""
    CACHE.mkdir(parents=True, exist_ok=True)
    path = CACHE / f"{name}.raw"
    index_path = CACHE / "fetches.json"
    try:
        index = json.loads(index_path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        index = {}
    entry = index.get(name) or {}
    if path.is_file() and entry.get("url") == url and entry.get("fetched_at"):
        return path.read_bytes(), entry["fetched_at"]

    req = urllib.request.Request(url, headers={
        "User-Agent": "Mozilla/5.0 (compatible; TFTKit set19 data builder)"})
    with urllib.request.urlopen(req, timeout=90) as response:
        body = response.read()
        status = response.status
        content_type = response.headers.get("Content-Type")
    fetched_at = _timestamp()
    tmp_path = path.with_suffix(path.suffix + ".tmp")
    tmp_path.write_bytes(body)
    os.replace(tmp_path, path)
    index[name] = {"url": url, "fetched_at": fetched_at, "status": status,
                   "content_type": content_type, "bytes": len(body),
                   "file": str(path)}
    index_tmp = index_path.with_suffix(".json.tmp")
    index_tmp.write_text(json.dumps(index, indent=2) + "\n", encoding="utf-8")
    os.replace(index_tmp, index_path)
    return body, fetched_at


def _json_source(name, url):
    raw, fetched_at = _get_cached(name, url)
    return json.loads(raw.decode("utf-8")), fetched_at


def _norm(value):
    return re.sub(r"[^a-z0-9]", "", str(value or "").lower())


def _norm_trait(value):
    normalized = _norm(value)
    # LoLChess encodes the ampersand in this Set 19 trait as "RnB" on unit
    # records, while its trait ref and Data Dragon display name are "R&B".
    return "rb" if normalized == "rnb" else normalized


def _trait_key(name):
    return re.sub(r"[^A-Za-z0-9]", "", name)


def _clean_lolchess(value, keep_icons=False, keep_breaks=False):
    value = html.unescape(value or "")
    if keep_breaks:
        value = re.sub(r"(?:\s*<br\s*/?>\s*){2,}", "\n\n", value,
                       flags=re.I)
        value = re.sub(r"\s*<br\s*/?>\s*", "\n", value, flags=re.I)
    else:
        value = re.sub(r"<br\s*/?>", " ", value, flags=re.I)
    if not keep_icons:
        value = re.sub(r"%i:\w+%", "", value, flags=re.I)
        value = re.sub(r"\(\s*\)", "", value)
    value = re.sub(r"<[^>]+>", "", value)
    if keep_breaks:
        value = re.sub(r"[^\S\n]+", " ", value)
        value = re.sub(r" *\n *", "\n", value)
        return re.sub(r"\n{3,}", "\n\n", value).strip()
    return re.sub(r"\s+", " ", value).strip()


_LIVE_COUNTER = re.compile(r"\(\s*\?\s*/\s*\d+\s*\)")
_TIER_STAR_PREFIX = re.compile(r"^\(\s*\d+\s*%i:Star%\s*\)\s*", re.I)
_NUMBER = re.compile(r"\d+(?:\.\d+)?")


def _trait_lead(desc):
    """Trait summary without the in-game live counters.

    LoLChess copies Riot's tooltip, which ends with live readouts such as
    "Health: ?%" or "(?/7)". Those are filled in by the client during a game,
    so on a static page they are only noise.
    """
    text = _LIVE_COUNTER.sub("", desc or "")
    lines = [line.rstrip() for line in text.split("\n")]
    kept = [line for line in lines if "?" not in line]
    return re.sub(r"\n{3,}", "\n\n", "\n".join(kept)).strip()


def _trait_tiers(lc, blitz, bp):
    """Per-breakpoint effect text: LoLChess `stats`, Blitz `bonuses` fallback.

    Returns (tiers, source, disagreements). Icon tokens (%i:scaleAP%) are kept
    so the page can render stat icons; markup is stripped. Where both sources
    give a tier, their numbers are compared and any mismatch is reported.
    """
    lc_stats = lc.get("stats") or {}
    blitz_by_n = {}
    for bonus in blitz.get("bonuses") or []:
        n = bonus.get("needed")
        if isinstance(n, (int, float)) and bonus.get("effect") and n not in blitz_by_n:
            blitz_by_n[n] = bonus["effect"]
    tiers, used, issues = [], set(), []
    for n in bp:
        lc_text = lc_stats.get(str(n))
        bz_text = blitz_by_n.get(n)
        lc_clean = _TIER_STAR_PREFIX.sub("", _clean_lolchess(lc_text, keep_icons=True)) if lc_text else ""
        bz_clean = _clean_lolchess(bz_text, keep_icons=True) if bz_text else ""
        if lc_clean and bz_clean:
            lc_nums = sorted(_NUMBER.findall(re.sub(r"%i:\w+%", "", lc_clean)))
            bz_nums = sorted(_NUMBER.findall(re.sub(r"%i:\w+%", "", bz_clean)))
            if lc_nums != bz_nums:
                issues.append({"breakpoint": n, "lolchess": lc_clean, "blitz": bz_clean})
        text = lc_clean or bz_clean
        if lc_clean:
            used.add("lolchess")
        elif bz_clean:
            used.add("blitz")
        tiers.append(text)
    if not any(tiers):
        return [], None, issues
    source = "+".join(sorted(used))
    return tiers, source, issues


def _query_data(html_text, query_name):
    match = re.search(
        r'<script[^>]+id=["\']__NEXT_DATA__["\'][^>]*>(.*?)</script>',
        html_text, re.S | re.I)
    if not match:
        raise ValueError("LoLChess __NEXT_DATA__ payload not found")
    state = json.loads(match.group(1))["props"]["pageProps"]["dehydratedState"]
    for query in state["queries"]:
        key = query.get("queryKey") or []
        if query_name in key and "en" in key and "set19" in key:
            return query.get("state", {}).get("data", {})
    raise ValueError(f"LoLChess English Set 19 {query_name} query not found")


def _loose_cost(champion):
    value = champion.get("cost")
    return value[0] if isinstance(value, list) and value else value


def _source_traits(champion, source, blitz_traits_by_id=None):
    if source == "lolchess":
        return {_norm_trait(trait) for trait in champion.get("traits") or []}
    trait_ids = list(champion.get("origin") or []) + list(champion.get("class") or [])
    pool = blitz_traits_by_id or {}
    return {_norm_trait(pool[key]["name"]) for key in trait_ids if key in pool}


def _match_champions(official, refs, source, blitz_traits_by_id=None):
    """Match by official display name/cost; use source ID only to break ties."""
    index = defaultdict(list)
    for ref in refs:
        index[(_norm(ref.get("name")), _loose_cost(ref))].append(ref)
    joined = {}
    used = set()
    unmatched = []
    for champion in official:
        key = (_norm(champion["name"]), champion["cost"])
        options = index.get(key, [])
        if len(options) > 1:
            official_id = champion.get("id")
            id_matches = [ref for ref in options
                          if (ref.get("ingameKey") or ref.get("apiKey")) == official_id]
            if len(id_matches) == 1:
                options = id_matches
            else:
                unmatched.append(f"ambiguous {source} match for {champion['name']} "
                                 f"({champion['cost']} cost): {len(options)} candidates")
                continue
        if len(options) != 1:
            unmatched.append(f"{source} match missing for {champion['name']} "
                             f"({champion['cost']} cost)")
            continue
        ref = options[0]
        identity = id(ref)
        if identity in used:
            unmatched.append(f"{source} record matched more than once: {champion['name']}")
            continue
        used.add(identity)
        joined[champion["id"]] = ref
    if unmatched:
        raise ValueError("\n".join(unmatched))
    return joined, len(official), len(used)


def _dd_icon(version, record):
    image = record.get("image") or {}
    filename = image.get("icon") or image.get("full")
    group = image.get("group")
    if not filename or not group:
        return None
    return f"https://ddragon.leagueoflegends.com/cdn/{version}/img/{group}/{filename}"


def _sync_champion_icons(champions):
    """Cache official portraits once and keep API preview assets in sync."""
    icon_dir = CACHE / "champion-icons"
    icon_dir.mkdir(parents=True, exist_ok=True)
    index_path = CACHE / "fetches.json"
    try:
        index = json.loads(index_path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        index = {}
    assets = HERE / "api" / "assets" / "champions"
    assets.mkdir(parents=True, exist_ok=True)
    failures = []
    for champion in champions:
        key, url = champion["key"], champion.get("icon")
        if not url or not re.fullmatch(r"[A-Za-z0-9_-]+", key):
            failures.append(f"invalid Data Dragon portrait for {key!r}")
            continue
        cache_path = icon_dir / f"{key}.raw"
        cache_entry = index.get(f"icon:{key}") or {}
        if not (cache_path.is_file() and cache_entry.get("url") == url
                and cache_entry.get("fetched_at")):
            time.sleep(0.12)
            req = urllib.request.Request(url, headers={
                "User-Agent": "Mozilla/5.0 (compatible; TFTKit set19 icon cache)"})
            try:
                with urllib.request.urlopen(req, timeout=45) as response:
                    body = response.read()
                    status = response.status
                    content_type = response.headers.get("Content-Type")
                if status != 200 or not body.startswith(b"\x89PNG\r\n\x1a\n"):
                    raise ValueError(f"not a PNG (status {status}, {content_type})")
                cache_path.write_bytes(body)
                fetched_at = _timestamp()
                index[f"icon:{key}"] = {
                    "url": url, "fetched_at": fetched_at, "status": status,
                    "content_type": content_type, "bytes": len(body),
                    "file": str(cache_path),
                }
            except Exception as error:
                failures.append(f"{key}: {error}")
                continue
        body = cache_path.read_bytes()
        if not body.startswith(b"\x89PNG\r\n\x1a\n"):
            failures.append(f"{key}: cached icon is not a PNG")
            continue
        (assets / f"{key}.png").write_bytes(body)
    tmp = index_path.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(index, indent=2) + "\n", encoding="utf-8")
    os.replace(tmp, index_path)
    if failures:
        raise ValueError("Data Dragon portrait sync failed: " + "; ".join(failures))
    return index


def _styles_and_breakpoints(lol_trait, member_count):
    source_styles = lol_trait.get("styles") or []
    styles = []
    bp = []
    for item in source_styles:
        minimum = item.get("min")
        if not isinstance(minimum, (int, float)):
            continue
        bp.append(minimum)
        row = {"style": CONFIG.STYLE_NAMES.get(item.get("style"),
                                                item.get("style", "bronze")),
               "min": minimum}
        if item.get("max") is not None:
            row["max"] = item["max"]
        styles.append(row)
    # Traits carried by one unit are unique to that champion, not useful
    # breakpoint goals. Preserve the source rows separately for provenance.
    if member_count == 1 and bp and max(bp) <= 1:
        styles = [{"style": "unique", "min": min(bp),
                   **({"max": 1} if min(bp) < 1 else {})}]
    return sorted(set(bp)), styles, source_styles


def build_collab_groups(champions, combos_path=None):
    """Load and validate the captured Collab membership data without fetching."""
    path = Path(combos_path) if combos_path else CACHE / "lolchess_collab_combos.json"
    payload = json.loads(path.read_text(encoding="utf-8"))
    combos = payload.get("combos") or []
    roster = {champion["key"]: champion for champion in champions}
    # The captured Collab bundle used this one legacy Ahri identifier; the
    # current Data Dragon roster uses DA_19_Ahri for the same Set 19 unit.
    key_aliases = {"DA_Ahri19": "DA_19_Ahri"}
    groups = []
    probability = 0.0
    for index, combo in enumerate(combos, 1):
        members = combo.get("champions") or []
        source_keys = [member.get("key") for member in members]
        keys = [key_aliases.get(key, key) for key in source_keys]
        if len(keys) not in (5, 6) or len(keys) != len(set(keys)):
            raise ValueError(f"Collab group {index} must contain 5 or 6 unique champions")
        for source_key, member in zip(source_keys, members):
            key = key_aliases.get(source_key, source_key)
            champion = roster.get(key)
            if champion is None:
                raise ValueError(f"Collab group {index} has unknown champion {source_key!r}")
            if champion.get("cost") != member.get("cost"):
                raise ValueError(f"Collab cost mismatch for {source_key}: "
                                 f"{member.get('cost')} != {champion.get('cost')}")
        chance = combo.get("probability")
        if not isinstance(chance, (int, float)) or chance <= 0:
            raise ValueError(f"Collab group {index} has invalid probability")
        probability += chance
        groups.append({"id": combo.get("key"), "label": f"Group {index}",
                       "champions": keys, "probability": chance})
    if len(groups) != 40 or abs(probability - 1.0) > 1e-9:
        raise ValueError(f"Expected 40 Collab groups totaling probability 1, got "
                         f"{len(groups)} groups and {probability}")
    if len({group["id"] for group in groups}) != len(groups) or any(
            not isinstance(group["id"], str) or not group["id"] for group in groups):
        raise ValueError("Collab group IDs must be unique non-empty strings")
    return groups


def add_collab_data(data, combos_path=None):
    groups = build_collab_groups(data["champions"], combos_path)
    base_collab = {champion["key"] for champion in data["champions"]
                   if "Collab" in champion.get("traits", [])}
    if base_collab != {"DA_Sona19"}:
        raise ValueError(f"Set 19 base Collab membership must be Sona only, got {base_collab}")
    data["collabGroups"] = groups
    data["collabSource"] = {
        "note": "Membership from LoLChess Collab Stats; independently cross-checked "
                "against TFTFlow Set 19 Collab table. LoLChess order is canonical; "
                "stable group keys identify groups. The captured bundle's legacy "
                "DA_Ahri19 key maps to the Set 19 roster key DA_19_Ahri.",
        "source": "https://lolchess.gg/collab",
        "crossCheck": "https://tftflow.com/tables/set19/collab",
        "fetched": "2026-12-02",
    }
    return data


def apply_count_semantics(data):
    """Apply configured trait contribution semantics to one built or cached set."""
    for key, count_by in CONFIG.TRAIT_COUNT_BY.items():
        if key not in data.get("traits", {}):
            raise ValueError(f"configured countBy trait {key!r} is missing")
        data["traits"][key]["countBy"] = count_by
    return data


def build(out_path=None):
    versions, versions_fetched = _json_source(
        "versions", CONFIG.DATA_DRAGON_VERSIONS)
    if not isinstance(versions, list) or not versions or not versions[0]:
        raise ValueError("Data Dragon versions list has no current version")
    version = versions[0]
    dd_champs, dd_champs_fetched = _json_source(
        "champions", CONFIG.DATA_DRAGON_CHAMPIONS.format(version=version))
    dd_traits, dd_traits_fetched = _json_source(
        "traits", CONFIG.DATA_DRAGON_TRAITS.format(version=version))
    lol_body, lol_fetched = _get_cached("lolchess", CONFIG.LOLCHESS_PAGE)
    lol_html = lol_body.decode("utf-8", "replace")
    lol_champions = _query_data(lol_html, "championRefs").get("champions") or []
    lol_traits = _query_data(lol_html, "traitsRefs").get("traits") or []
    blitz_units, blitz_units_fetched = _json_source("blitz_units", CONFIG.BLITZ_UNITS)
    blitz_traits, blitz_traits_fetched = _json_source("blitz_traits", CONFIG.BLITZ_TRAITS)

    official_champions = list((dd_champs.get("data") or {}).values())
    official_traits = list((dd_traits.get("data") or {}).values())
    if dd_champs.get("version") != version or dd_traits.get("version") != version:
        raise ValueError("Data Dragon champion/trait version differs from latest version")
    if any(not isinstance(c.get("cost"), int) or c["cost"] < 1
           for c in official_champions):
        raise ValueError("Data Dragon has an invalid champion cost")

    blitz_trait_values = list(blitz_traits.values())
    blitz_traits_by_id = {trait.get("apiKey"): trait for trait in blitz_trait_values
                          if trait.get("apiKey")}
    trait_by_norm = defaultdict(list)
    for trait in official_traits:
        trait_by_norm[_norm(trait.get("name"))].append(trait)
    lol_trait_by_norm = defaultdict(list)
    for trait in lol_traits:
        lol_trait_by_norm[_norm_trait(trait.get("name"))].append(trait)
    blitz_trait_by_norm = defaultdict(list)
    for trait in blitz_trait_values:
        blitz_trait_by_norm[_norm_trait(trait.get("name"))].append(trait)

    trait_errors = []
    trait_join = {}
    for dd_trait in official_traits:
        norm = _norm(dd_trait.get("name"))
        lc_matches = lol_trait_by_norm.get(norm, [])
        blitz_matches = blitz_trait_by_norm.get(norm, [])
        if len(lc_matches) != 1:
            trait_errors.append(f"LoLChess trait match {dd_trait.get('name')!r}: "
                                f"{len(lc_matches)} matches")
            continue
        if len(blitz_matches) != 1:
            trait_errors.append(f"Blitz trait match {dd_trait.get('name')!r}: "
                                f"{len(blitz_matches)} matches")
            continue
        trait_join[dd_trait["id"]] = (lc_matches[0], blitz_matches[0])
    if trait_errors:
        raise ValueError("\n".join(trait_errors))
    if len(trait_join) != len(official_traits):
        raise ValueError("not every Data Dragon trait was matched exactly once")

    trait_key_by_norm = {}
    for trait in official_traits:
        key = _trait_key(trait["name"])
        if key in trait_key_by_norm.values():
            raise ValueError(f"trait key collision for {trait['name']!r}")
        trait_key_by_norm[_norm(trait["name"])] = key

    lol_joined, _, lol_matched = _match_champions(
        official_champions, lol_champions, "LoLChess")
    blitz_joined, _, blitz_matched = _match_champions(
        official_champions, list(blitz_units.values()), "Blitz", blitz_traits_by_id)
    if lol_matched != len(official_champions) or blitz_matched != len(official_champions):
        raise ValueError("source match count differs from official roster")

    disagreements = []
    champions = []
    owner_counts = Counter()
    missing = defaultdict(list)
    for official in official_champions:
        lc = lol_joined[official["id"]]
        blitz = blitz_joined[official["id"]]
        lc_trait_names = {_norm_trait(value) for value in (lc.get("traits") or [])}
        blitz_trait_names = _source_traits(blitz, "blitz", blitz_traits_by_id)
        if lc_trait_names != blitz_trait_names:
            disagreements.append({
                "kind": "champion trait membership",
                "champion": official["name"],
                "lolchess_only": sorted(lc_trait_names - blitz_trait_names),
                "blitz_only": sorted(blitz_trait_names - lc_trait_names),
                "resolution": "retained LoLChess membership per source hierarchy"})
        trait_keys = []
        for trait_name in lc.get("traits") or []:
            norm = _norm_trait(trait_name)
            if norm not in trait_key_by_norm:
                raise ValueError(f"{official['name']} has unknown LoLChess trait {trait_name!r}")
            key = trait_key_by_norm[norm]
            if key not in trait_keys:
                trait_keys.append(key)
                owner_counts[key] += 1

        stats = {}
        field_map = (("health", "hpStars"), ("attackDamage", "adStars"))
        for source_field, target_field in field_map:
            value = lc.get(source_field)
            if (isinstance(value, list) and len(value) == 3
                    and all(isinstance(item, (int, float)) for item in value)):
                stats[target_field] = value
                stats["hp" if source_field == "health" else "ad"] = value[0]
            else:
                missing[source_field].append(official["name"])
        for source_field, target_field in (("attackSpeed", "as"),
                                           ("armor", "armor"),
                                           ("magicalResistance", "mr"),
                                           ("attackRange", "range")):
            value = lc.get(source_field)
            if isinstance(value, (int, float)):
                stats[target_field] = value
                if source_field == "attackRange":
                    stats["hexRange"] = value
            else:
                missing[source_field].append(official["name"])

        skill = lc.get("skill") or {}
        desc = _clean_lolchess(skill.get("desc"), keep_icons=True,
                               keep_breaks=True)
        ability = {}
        if skill.get("name"):
            ability["name"] = skill["name"]
        if desc:
            ability["desc"] = desc
            ability["descResolved"] = desc
        if skill.get("stats"):
            ability["stats"] = [_clean_lolchess(value)
                                 for value in skill["stats"]]
        for source_field in ("startingMana", "skillMana"):
            if isinstance(skill.get(source_field), (int, float)):
                ability[source_field] = skill[source_field]
        ability["source"] = "lolchess"
        if not ability.get("name") or not ability.get("descResolved"):
            missing["ability"].append(official["name"])

        unlock = lc.get("unlock")
        if isinstance(unlock, dict) and unlock.get("desc"):
            unlock = {"desc": unlock["desc"]}
            if isinstance(lc.get("unlock", {}).get("level"), (int, float)):
                unlock["level"] = lc["unlock"]["level"]
        else:
            unlock = None

        champion = {
            "key": official["id"],
            "name": official["name"],
            "cost": official["cost"],
            "traits": trait_keys,
            "icon": _dd_icon(version, official),
            "stats": stats,
            "ability": ability,
            "role": lc.get("role"),
        }
        if isinstance(ability.get("startingMana"), (int, float)) \
                and isinstance(ability.get("skillMana"), (int, float)):
            champion["mana"] = {"start": ability["startingMana"],
                                "max": ability["skillMana"]}
        else:
            missing["mana"].append(official["name"])
        if unlock:
            champion["unlock"] = unlock
        champions.append(champion)

    traits = {}
    for official in official_traits:
        lc, blitz = trait_join[official["id"]]
        key = trait_key_by_norm[_norm(official["name"])]
        lc_bp = [style.get("min") for style in lc.get("styles") or []
                 if isinstance(style.get("min"), (int, float))]
        blitz_bp = [bonus.get("needed") for bonus in blitz.get("bonuses") or []
                    if isinstance(bonus.get("needed"), (int, float))]
        if Counter(lc_bp) != Counter(blitz_bp):
            same_unique_tiers = sorted(set(lc_bp)) == sorted(set(blitz_bp))
            disagreements.append({
                "kind": "duplicate trait tier rows" if same_unique_tiers
                else "trait breakpoint list",
                "trait": official["name"],
                "lolchess": lc_bp,
                "blitz": blitz_bp,
                "resolution": "retained LoLChess breakpoint/style rows; duplicate "
                "Blitz rows were not merged into output" if same_unique_tiers
                else "retained LoLChess breakpoint/style rows"})
        lc_type = str(lc.get("type") or "").lower()
        blitz_type = str(blitz.get("type") or "").lower()
        if lc_type and blitz_type and lc_type != blitz_type:
            disagreements.append({
                "kind": "trait category",
                "trait": official["name"],
                "lolchess": lc_type,
                "blitz": blitz_type,
                "resolution": "retained LoLChess origin/class category"})
        bp, styles, source_styles = _styles_and_breakpoints(
            lc, owner_counts.get(key, 0))
        desc = _clean_lolchess(lc.get("desc"), keep_breaks=True)
        tiers, tier_source, tier_issues = _trait_tiers(lc, blitz, bp)
        for issue in tier_issues:
            disagreements.append({"kind": "trait tier text", "trait": official["name"],
                                  **issue, "resolution": "used LoLChess text"})
        trait = {
            "key": key,
            "name": official["name"],
            "icon": _dd_icon(version, official),
            "category": lc_type if lc_type in {"origin", "class"} else None,
            "bp": bp,
            "styles": styles,
            "sourceStyles": source_styles,
            "lead": _trait_lead(desc),
            "tiers": tiers,
            "desc": desc,
            "effectSource": "lolchess" if not tier_source else f"lolchess; tiers {tier_source}",
        }
        if owner_counts.get(key, 0) == 0:
            # Mystical Instrument is a progression-only trait with a source
            # breakpoint of zero and no fieldable champion. Keep it in the
            # official trait inventory, but do not offer it as a board goal.
            trait["bp"] = []
            trait["styles"] = []
            trait["tiers"] = []
            trait["effectSource"] = "lolchess"
            trait["nonScoring"] = True
            trait["note"] = "No Set 19 fieldable champion lists this progression trait."
        traits[key] = trait

    # Report every source-only LoLChess trait and cross-check all champion trait
    # memberships; records outside Data Dragon's roster cannot add champions.
    dd_norms = {_norm(champion["name"]) for champion in official_champions}
    lol_extras = sorted({champion.get("name", "") for champion in lol_champions
                         if _norm(champion.get("name")) not in dd_norms})
    blitz_norms = {_norm(champion.get("name")) for champion in blitz_units.values()}
    blitz_extras = sorted({champion.get("name", "")
                           for champion in blitz_units.values()
                           if _norm(champion.get("name")) not in dd_norms})

    if any(not champion["icon"] for champion in champions):
        raise ValueError("a Data Dragon champion has no usable icon path")
    if any(not trait["icon"] for trait in traits.values()):
        raise ValueError("a Data Dragon trait has no usable icon path")
    if len({champion["key"] for champion in champions}) != len(champions):
        raise ValueError("duplicate Data Dragon champion IDs")

    metadata = _sync_champion_icons(champions)
    icon_times = sorted(
        item["fetched_at"] for key, item in metadata.items()
        if key.startswith("icon:") and item.get("fetched_at"))
    if len(icon_times) != len(champions):
        raise ValueError(f"cached {len(icon_times)} of {len(champions)} Data Dragon icons")
    source_dates = {
        "versions": metadata.get("versions", {}).get("fetched_at", versions_fetched),
        "champions": metadata.get("champions", {}).get("fetched_at", dd_champs_fetched),
        "traits": metadata.get("traits", {}).get("fetched_at", dd_traits_fetched),
        "lolchess": metadata.get("lolchess", {}).get("fetched_at", lol_fetched),
        "blitz_units": metadata.get("blitz_units", {}).get("fetched_at", blitz_units_fetched),
        "blitz_traits": metadata.get("blitz_traits", {}).get("fetched_at", blitz_traits_fetched),
        "champion_icons": {
            "count": len(icon_times), "first": icon_times[0], "last": icon_times[-1],
        },
    }
    source = (
        f"Data Dragon (official, version {version}; roster/cost/names/icons) "
        f"{CONFIG.DATA_DRAGON_CHAMPIONS.format(version=version)} and "
        f"{CONFIG.DATA_DRAGON_TRAITS.format(version=version)}; LoLChess "
        f"({CONFIG.LOLCHESS_PAGE}; traits, breakpoints/styles, category, stats, "
        f"mana, ability text, unlock conditions) cross-checked with Blitz "
        f"({CONFIG.BLITZ_UNITS}; {CONFIG.BLITZ_TRAITS}); fetch times UTC: "
        f"Data Dragon champions {source_dates['champions']}, traits "
        f"{source_dates['traits']}, champion icon files ({len(icon_times)}) "
        f"{source_dates['champion_icons']['first']} to "
        f"{source_dates['champion_icons']['last']}, LoLChess "
        f"{source_dates['lolchess']}, Blitz units {source_dates['blitz_units']}, "
        f"traits {source_dates['blitz_traits']}."
    )
    note = (
        "Data Dragon is authoritative for roster, names, shop cost and icons; "
        "LoLChess supplies the missing Set 19 fields and Blitz was cross-checked. "
        "Data Dragon does not provide confirmed Set 19 shop odds or pool sizes; "
        "the roll-odds page is hidden. Unlock conditions are shown only where "
        "LoLChess supplied them. No Riot team-planner mapping or pool data was "
        "available; neither was inferred."
    )
    ability_note = (
        f"Stats, mana and numeric ability text from LoLChess Set 19 championRefs "
        f"fetched {source_dates['lolchess']}; Riot Data Dragon version {version} "
        "does not provide these fields. Missing source values are omitted."
    )
    data = {
        **CONFIG.METADATA,
        "teamPlannerSet": None,
        "gameBuild": version,
        "source": source,
        "note": note,
        "abilityNote": ability_note,
        "builtAt": datetime.datetime.now().astimezone().isoformat(timespec="seconds"),
        "traits": traits,
        "champions": sorted(champions, key=lambda champion: (champion["cost"],
                                                               champion["name"],
                                                               champion["key"])),
        "handEdits": [],
        "sourceAudit": {
            "dataDragonChampions": len(official_champions),
            "dataDragonTraits": len(official_traits),
            "lolchessChampionsMatched": lol_matched,
            "blitzChampionsMatched": blitz_matched,
            "lolchessTraitsMatched": len(trait_join),
            "blitzTraitsMatched": len(trait_join),
            "lolchessSourceOnlyChampionRecords": lol_extras,
            "blitzSourceOnlyChampionRecords": blitz_extras,
            "disagreements": disagreements,
            "missingFields": dict(missing),
            "fetchTimesUtc": source_dates,
        },
    }
    apply_count_semantics(data)
    add_collab_data(data)

    print(f"Data Dragon {version}: {len(champions)} champions; "
          f"{len(traits)} traits; costs {dict(sorted(Counter(c['cost'] for c in champions).items()) )}")
    print(f"Matched exactly: {lol_matched}/{len(champions)} LoLChess champions, "
          f"{blitz_matched}/{len(champions)} Blitz champions, "
          f"{len(trait_join)}/{len(official_traits)} traits in each.")
    print(f"Source-only records: LoLChess {len(lol_extras)}, Blitz {len(blitz_extras)}")
    print(f"Cross-source disagreements: {len(disagreements)}")
    for disagreement in disagreements:
        print("  disagreement:", json.dumps(disagreement, ensure_ascii=False,
                                             sort_keys=True))
    for field, names in sorted(missing.items()):
        if names:
            print(f"  unavailable {field} ({len(names)}): {', '.join(names)}")
    print("Fetch times UTC:", json.dumps(source_dates, sort_keys=True))

    out = Path(out_path or DEFAULT_OUT).resolve()
    out.parent.mkdir(parents=True, exist_ok=True)
    tmp = out.with_suffix(out.suffix + ".tmp")
    tmp.write_text(json.dumps(data, separators=(",", ":"), ensure_ascii=False),
                   encoding="utf-8")
    precomputed = out.parent / "precomputed-default.json"
    precomputed_tmp = precomputed.with_suffix(precomputed.suffix + ".tmp")
    import subprocess
    try:
        subprocess.run(["node", str(HERE / "precompute_default.js"),
                        "--data", str(tmp), "--out", str(precomputed_tmp)],
                       check=True)
        os.replace(precomputed_tmp, precomputed)
        os.replace(tmp, out)
    except Exception:
        for path in (tmp, precomputed_tmp):
            if path.exists():
                path.unlink()
        raise
    if out == DEFAULT_OUT.resolve():
        # Preserve the old Set 19 top-level data paths for tests and external
        # scripts; the application and API use the explicit per-set folders.
        compatibility = HERE / "web" / "traits"
        for source_path, target_path in (
                (out, compatibility / "data.json"),
                (precomputed, compatibility / "precomputed-default.json")):
            alias_tmp = target_path.with_suffix(target_path.suffix + ".tmp")
            alias_tmp.write_bytes(source_path.read_bytes())
            os.replace(alias_tmp, target_path)
    print(f"wrote {out}: {len(champions)} champions, {len(traits)} traits")
    return data


def write_count_semantics_only(out_path=None):
    """Patch configured count semantics into cached JSON without source fetches."""
    out = Path(out_path or DEFAULT_OUT).resolve()
    data = json.loads(out.read_text(encoding="utf-8"))
    apply_count_semantics(data)
    content = json.dumps(data, separators=(",", ":"), ensure_ascii=False)
    tmp = out.with_suffix(out.suffix + ".tmp")
    tmp.write_text(content, encoding="utf-8")
    precomputed = out.parent / "precomputed-default.json"
    precomputed_tmp = precomputed.with_suffix(precomputed.suffix + ".tmp")
    import subprocess
    try:
        subprocess.run(["node", str(HERE / "precompute_default.js"),
                        "--data", str(tmp), "--out", str(precomputed_tmp)],
                       check=True)
        os.replace(tmp, out)
        os.replace(precomputed_tmp, precomputed)
    except Exception:
        for path in (tmp, precomputed_tmp):
            if path.exists():
                path.unlink()
        raise
    if out == DEFAULT_OUT.resolve():
        compatibility = HERE / "web" / "traits"
        (compatibility / "data.json").write_bytes(out.read_bytes())
        (compatibility / "precomputed-default.json").write_bytes(precomputed.read_bytes())
    print(f"wrote {out}: configured trait count semantics; refreshed {precomputed}")
    return data


def refresh_trait_text(data):
    """Recompute trait lead/tiers for an existing build from the cached sources."""
    lol_body, _ = _get_cached("lolchess", CONFIG.LOLCHESS_PAGE)
    lol_traits = _query_data(lol_body.decode("utf-8", "replace"), "traitsRefs").get("traits") or []
    blitz = json.loads((CACHE / "blitz_traits.raw").read_text(encoding="utf-8"))
    lc_by_name = {_norm(t.get("name")): t for t in lol_traits}
    bz_by_name = {_norm(t.get("name")): t for t in blitz.values()}
    report = {"traits": 0, "withTiers": 0, "disagreements": []}
    for trait in data["traits"].values():
        report["traits"] += 1
        lc = lc_by_name.get(_norm(trait["name"]), {})
        bz = bz_by_name.get(_norm(trait["name"]), {})
        trait["lead"] = _trait_lead(trait.get("desc", ""))
        tiers, source, issues = _trait_tiers(lc, bz, trait.get("bp") or [])
        trait["tiers"] = tiers
        trait["effectSource"] = "lolchess" if not source else f"lolchess; tiers {source}"
        report["withTiers"] += bool(tiers)
        for issue in issues:
            report["disagreements"].append({"kind": "trait tier text", "trait": trait["name"],
                                            **issue, "resolution": "used LoLChess text"})
    audit = data.setdefault("sourceAudit", {})
    others = [d for d in audit.get("disagreements", []) if d.get("kind") != "trait tier text"]
    audit["disagreements"] = others + report["disagreements"]
    return report


def _load_fetch_metadata():
    try:
        return json.loads((CACHE / "fetches.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", default=None, help="output data.json path")
    parser.add_argument("--collab-only", action="store_true",
                        help="add cached Collab groups to the existing Set 19 build without network access")
    parser.add_argument("--collab-source", default=None,
                        help="captured LoLChess Collab JSON, defaults to TMPDIR/tft19-cache")
    parser.add_argument("--count-semantics-only", action="store_true",
                        help="apply configured trait count semantics and regenerate the default offline")
    parser.add_argument("--trait-text-only", action="store_true",
                        help="refresh trait lead/tier text in the existing Set 19 build from cached sources")
    args = parser.parse_args()
    if args.count_semantics_only:
        write_count_semantics_only(args.out)
    elif args.trait_text_only:
        out = Path(args.out or DEFAULT_OUT).resolve()
        base = json.loads(out.read_text(encoding="utf-8"))
        report = refresh_trait_text(base)
        content = json.dumps(base, separators=(",", ":"), ensure_ascii=False)
        out.write_text(content, encoding="utf-8")
        if out == DEFAULT_OUT.resolve():
            (HERE / "web" / "traits" / "data.json").write_text(content, encoding="utf-8")
        print(f"wrote {out}: tier text for {report['withTiers']}/{report['traits']} traits; "
              f"{len(report['disagreements'])} source disagreements")
        for issue in report["disagreements"]:
            print("  disagreement:", json.dumps(issue, ensure_ascii=False))
    elif args.collab_only:
        out = Path(args.out or DEFAULT_OUT).resolve()
        base = json.loads(out.read_text(encoding="utf-8"))
        add_collab_data(base, args.collab_source)
        content = json.dumps(base, separators=(",", ":"), ensure_ascii=False)
        out.write_text(content, encoding="utf-8")
        if out == DEFAULT_OUT.resolve():
            (HERE / "web" / "traits" / "data.json").write_text(content, encoding="utf-8")
        print(f"wrote {out}: {len(base['collabGroups'])} validated Collab groups")
    else:
        build(args.out)
