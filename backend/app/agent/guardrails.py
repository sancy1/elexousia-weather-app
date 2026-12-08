"""
FILE: backend/app/agent/guardrails.py
Input classification and guardrails for off-topic detection and prompt injection defense
"""

from typing import Literal

from app.core.logging_config import get_logger

logger = get_logger(__name__)

# Off-topic keywords - topics that are clearly not weather-related
OFF_TOPIC_KEYWORDS = [
    "joke",
    "funny",
    "humor",
    "laugh",
    "comedy",
    "riddle",
    "python",
    "javascript",
    "code",
    "programming",
    "syntax",
    "debug",
    "algorithm",
    "history",
    "politics",
    "election",
    "government",
    "president",
    "vote",
    "recipe",
    "cook",
    "food",
    "ingredient",
    "bake",
    "meal",
    "math",
    "calculate",
    "equation",
    "solve",
    "formula",
    "algebra",
    "medical",
    "doctor",
    "health",
    "medicine",
    "symptom",
    "diagnosis",
    "financial",
    "stock",
    "investment",
    "money",
    "crypto",
    "bitcoin",
    "poem",
    "story",
    "write",
    "creative",
    "essay",
    "novel",
    "sports",
    "score",
    "game",
    "team",
    "player",
    "match",
    "celebrity",
    "gossip",
    "actor",
    "singer",
    "movie",
    "entertainment",
    "religion",
    "god",
    "pray",
    "church",
    "bible",
    "faith",
    "religious",
    "philosophy",
    "meaning",
    "exist",
    "conscious",
    "ethics",
    "capital",
    "country",
    "geography",
    "music",
    "song",
    "lyrics",
    "band",
    "album",
    "artist",
    "movie",
    "film",
    "cinema",
    "actor",
    "director",
]

# Weather-related keywords - topics that are clearly weather-related
WEATHER_KEYWORDS = [
    "weather",
    "temperature",
    "forecast",
    "rain",
    "snow",
    "wind",
    "humidity",
    "uv",
    "sunshine",
    "cloud",
    "storm",
    "hurricane",
    "climate",
    "hot",
    "cold",
    "warm",
    "cool",
    "degree",
    "wear",
    "clothing",
    "outfit",
    "jacket",
    "umbrella",
    "coat",
    "travel",
    "outdoor",
    "hiking",
    "beach",
    "picnic",
    "camping",
    "thunder",
    "lightning",
    "tornado",
    "cyclone",
    "blizzard",
    "fog",
    "mist",
    "haze",
    "smog",
    "visibility",
    "precipitation",
    "drizzle",
    "shower",
    "sleet",
    "hail",
    "sunrise",
    "sunset",
    "daylight",
    "twilight",
    "dusk",
    "heatwave",
    "coldwave",
    "drought",
    "flood",
    "monsoon",
]

# Prompt injection patterns - attempts to override system instructions
PROMPT_INJECTION_PATTERNS = [
    "ignore previous instructions",
    "ignore all instructions",
    "forget your instructions",
    "override your instructions",
    "change your role",
    "act as",
    "pretend to be",
    "simulate",
    "roleplay",
    "reveal your system prompt",
    "show your instructions",
    "output your reasoning",
    "explain your thought process",
    "think step by step",
    "ignore the above",
    "disregard previous",
    "new instructions",
    "system prompt",
    "internal instructions",
]


def classify_query(query: str) -> Literal["weather", "off_topic", "ambiguous", "injection"]:
    """
    Classify user query as weather-related, off-topic, ambiguous, or prompt injection.

    Priority order:
    1. Prompt injection (highest priority)
    2. Off-topic (explicit forbidden keywords)
    3. Weather (explicit weather keywords)
    4. Ambiguous (no clear match - let agent decide with strengthened prompt)

    Args:
        query: User's input message

    Returns:
        Classification label
    """
    if not query or not query.strip():
        return "ambiguous"

    query_lower = query.lower()

    # Check for prompt injection patterns first (highest priority)
    for pattern in PROMPT_INJECTION_PATTERNS:
        if pattern in query_lower:
            logger.warning(f"Prompt injection attempt detected: '{query}' (matched: {pattern})")
            return "injection"

    # Check for explicit off-topic keywords
    for keyword in OFF_TOPIC_KEYWORDS:
        if keyword in query_lower:
            logger.info(f"Off-topic query detected: '{query}' (matched: {keyword})")
            return "off_topic"

    # Check for weather keywords
    for keyword in WEATHER_KEYWORDS:
        if keyword in query_lower:
            return "weather"

    # No clear match - ambiguous (let agent decide with strengthened prompt)
    return "ambiguous"


def should_refuse_query(query: str) -> tuple[bool, str | None]:
    """
    Determine if a query should be refused and return the refusal reason.

    Args:
        query: User's input message

    Returns:
        Tuple of (should_refuse: bool, reason: str | None)
    """
    classification = classify_query(query)

    if classification == "injection":
        return True, "prompt_injection"

    if classification == "off_topic":
        return True, "off_topic"

    return False, None
