"""Capability-guarded local Model Context Protocol (MCP) server for HIYELX."""

from hiyelx.mcp.server import (
    MCP_PROTOCOL_VERSION,
    HiyelxMcpServer,
    McpAuditEntry,
    McpCapabilityPolicy,
)

__all__ = [
    "HiyelxMcpServer",
    "MCP_PROTOCOL_VERSION",
    "McpAuditEntry",
    "McpCapabilityPolicy",
]
