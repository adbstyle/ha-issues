"""Konstanten."""

DOMAIN = "family_tasks"
NAME = "Family tasks"
VERSION = "0.9.1"

CONF_MEMBERS = "members"
CONF_PARENTS = "parents"

PRIVATE = "privat"
PARENTS = "eltern"
FAMILY = "familie"
VISIBILITIES = (PRIVATE, PARENTS, FAMILY)

# Spalten des Boards; «Erledigt» ist `completed`.
STATUSES = ("offen", "laufend", "wartet")

# Issue-Typen.
TYPES = ("task", "idea")
# Mit diesem Label wurde bis 0.8 eine Idee gekennzeichnet.
IDEA_TAGS = ("idee", "idea")

PANEL_PATH = "family-tasks"
STATIC_URL = "/family_tasks_static"
MCP_URL = "/api/family_tasks/mcp"
