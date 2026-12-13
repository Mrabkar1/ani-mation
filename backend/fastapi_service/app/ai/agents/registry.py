"""Multi-Agent Registry & explicit execution ACL boundaries."""
from __future__ import annotations

from dataclasses import dataclass, field


@dataclass
class AgentPolicy:
    id: str
    name: str
    role: str
    allowed_mcp_servers: tuple[str, ...]
    allowed_tools: tuple[str, ...]
    require_human_approval: bool = True
    max_steps: int = 8
    enabled: bool = True
    metadata: dict[str, str] = field(default_factory=dict)


class AgentRegistry:
    def __init__(self) -> None:
        self._agents: dict[str, AgentPolicy] = {
            "agent-studio-director": AgentPolicy(
                id="agent-studio-director",
                name="Studio Architecture & Motion Agent",
                role="Orchestrates scene audits, motion spec verification, and RAG retrieval via MCP.",
                allowed_mcp_servers=("mcp-kinetix-internal",),
                allowed_tools=(
                    "studio.validate_motion_spec",
                    "studio.list_interpolations",
                    "studio.rag_search",
                    "studio.get_platform_health",
                ),
                require_human_approval=True,
                max_steps=8,
            ),
            "agent-studio-copilot": AgentPolicy(
                id="agent-studio-copilot",
                name="Animation Timeline Co-Pilot Agent",
                role="Plans keyframe easing adjustments and searches documentation via RAG.",
                allowed_mcp_servers=("mcp-kinetix-internal",),
                allowed_tools=("studio.validate_motion_spec", "studio.list_interpolations", "studio.rag_search"),
                require_human_approval=False,
                max_steps=6,
            ),
        }

    def get(self, agent_id: str) -> AgentPolicy | None:
        return self._agents.get(agent_id)

    def register(self, policy: AgentPolicy) -> AgentPolicy:
        self._agents[policy.id] = policy
        return policy

    def list_all(self) -> list[AgentPolicy]:
        return list(self._agents.values())

    def can_invoke_tool(self, agent_id: str, server_id: str, tool_name: str) -> tuple[bool, str]:
        policy = self._agents.get(agent_id)
        if not policy or not policy.enabled:
            return False, f"Agent '{agent_id}' is not registered or disabled"
        if "*" not in policy.allowed_mcp_servers and server_id not in policy.allowed_mcp_servers:
            return False, f"Agent '{agent_id}' lacks access to MCP server '{server_id}'"
        if "*" not in policy.allowed_tools and tool_name not in policy.allowed_tools:
            return False, f"Agent '{agent_id}' lacks permission for tool '{tool_name}'"
        return True, ""
