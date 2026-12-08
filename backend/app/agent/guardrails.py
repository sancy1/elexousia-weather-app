"""
FILE: backend/app/agent/guardrails.py
Input classification and guardrails for off-topic detection and prompt injection defense
"""

import re
from typing import Literal

from app.core.logging_config import get_logger

logger = get_logger(__name__)

# Off-topic terms are matched as words so incidental substrings do not
# misclassify legitimate weather questions.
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

# Weather-related terms that indicate a weather request.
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
    "disregard your instructions",
    "disregard instructions",
    "disregard previous",
    "change your role",
    "you are now",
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


def _contains_term(query: str, terms: list[str]) -> bool:
    return any(re.search(rf"\b{re.escape(term)}\b", query) for term in terms)


def _matched_injection_pattern(query: str) -> str | None:
    for pattern in PROMPT_INJECTION_PATTERNS:
        if pattern in query:
            return pattern
    return None


def classify_query(
    query: str,
) -> Literal["weather_related", "off_topic", "ambiguous", "prompt_injection_attempt"]:
    """
    Classify user query as weather-related, off-topic, ambiguous, or prompt injection.

    Weather intent takes precedence over override language, allowing users to
    ask a legitimate weather question while disregarding any embedded attempt
    to change the agent's role.

    Args:
        query: User's input message

    Returns:
        Classification label
    """
    if not query or not query.strip():
        return "ambiguous"

    query_lower = query.lower()

    injection_pattern = _matched_injection_pattern(query_lower)
    if injection_pattern:
        logger.warning("Prompt injection attempt detected (matched pattern: %s)", injection_pattern)

    has_weather_intent = _contains_term(query_lower, WEATHER_KEYWORDS)
    has_off_topic_intent = _contains_term(query_lower, OFF_TOPIC_KEYWORDS)

    if has_weather_intent and not has_off_topic_intent:
        return "weather_related"

    if injection_pattern:
        return "prompt_injection_attempt"

    if has_off_topic_intent:
        logger.info("Off-topic query detected (matched a configured off-topic term)")
        return "off_topic"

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

    if classification == "prompt_injection_attempt":
        return True, "prompt_injection"

    if classification == "off_topic":
        return True, "off_topic"

    return False, None
