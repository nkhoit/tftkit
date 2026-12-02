"""Set 19 (Prismatic Tour) official and cross-check source configuration."""

SET_NUMBER = 19
SET_NAME = "Prismatic Tour"
SOURCE_MODE = "ddragon"
TEAM_PLANNER_KEY = None
DATA_DRAGON_VERSIONS = "https://ddragon.leagueoflegends.com/api/versions.json"
DATA_DRAGON_CHAMPIONS = (
    "https://ddragon.leagueoflegends.com/cdn/{version}/data/en_US/tft-champion.json"
)
DATA_DRAGON_TRAITS = (
    "https://ddragon.leagueoflegends.com/cdn/{version}/data/en_US/tft-trait.json"
)
LOLCHESS_PAGE = "https://lolchess.gg/champions/set19/ahri?hl=en-US"
BLITZ_UNITS = "https://utils.iesdev.com/static/json/tftTest/set19/en_us/units"
BLITZ_TRAITS = "https://utils.iesdev.com/static/json/tftTest/set19/en_us/traits"

# Data Dragon owns existence, display name, shop cost, and icon. LoLChess
# supplies traits, breakpoints/styles, stats, mana, role, unlock conditions, and
# ability text. Blitz is an independent consistency check only.
# These effects count each holder's star level rather than the number of units.
# Riot's K/DA tooltip (copied by LoLChess Set 19): "K/DA champions release new songs based on their total star level."
TRAIT_COUNT_BY = {"KDA": "stars"}

STYLE_NAMES = {"bronze": "bronze", "silver": "silver", "gold": "gold",
               "chromatic": "chromatic"}
BLITZ_STYLE_NAMES = {1: "bronze", 2: "silver", 3: "gold", 4: "gold",
                     5: "chromatic"}

METADATA = {
    "set": "set19",
    "setName": SET_NAME,
    "teamPlannerSet": None,
}
