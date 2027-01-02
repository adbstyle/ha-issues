"""Konstanten."""

DOMAIN = "family_tasks"
NAME = "Family tasks"
VERSION = "0.11.0"

# Die Einrichtung nennt die ersten Mitmachenden; «parents» gibt es nur in Installationen bis 0.9.
CONF_MEMBERS = "members"
CONF_PARENTS = "parents"

# Sichtbarkeit: privat, alle Mitmachenden oder «team:<id>».
PRIVATE = "privat"
EVERYONE = "alle"
TEAM = "team:"
VISIBILITY_PATTERN = r"privat|alle|team:[0-9a-z]+"

# Spalten des Boards; «Erledigt» ist `completed`.
STATUSES = ("offen", "laufend", "wartet")

# Lösung eines erledigten Issues (Jira «Resolution»); offene haben keine.
RESOLUTIONS = ("done", "wontdo", "duplicate")

# Issue-Typen.
TYPES = ("task", "idea")
# Mit diesem Label wurde bis 0.8 eine Idee gekennzeichnet.
IDEA_TAGS = ("idee", "idea")

PANEL_PATH = "family-tasks"
STATIC_URL = "/family_tasks_static"
MCP_URL = "/api/family_tasks/mcp"
