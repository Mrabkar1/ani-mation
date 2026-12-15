"""Clean Dependency Injection container wiring platform repositories, AI modules, and MCP server."""
from __future__ import annotations

from dataclasses import dataclass

from ..ai.agents.registry import AgentRegistry
from ..ai.langchain.providers import LlmProviderFactory
from ..ai.langgraph.engine import StatefulGraphEngine
from ..ai.memory.store import ConversationMemoryService
from ..ai.rag.pipeline import RagService
from ..config.settings import Settings, get_settings
from ..core.alerts import CentralErrorAlertService
from ..core.observability import BoundedRateLimiter, MetricsRegistry
from ..core.system_graph import SystemArchitectureService
from ..events.bus import AsyncEventBus
from ..integrations.mcp.client import ExternalMcpRegistry
from ..repositories.base import PlatformRepository
from ..repositories.sqlite_repo import SqlitePlatformRepository
from ..services.platform_service import PlatformService
from ..services.webhook_service import WebhookService
from ..workers.task_queue import BackgroundTaskRunner
from ...mcp_server.server import NativeMcpServer


@dataclass
class PlatformContainer:
    settings: Settings
    repo: PlatformRepository
    metrics: MetricsRegistry
    rate_limiter: BoundedRateLimiter
    event_bus: AsyncEventBus
    workers: BackgroundTaskRunner
    platform: PlatformService
    webhooks: WebhookService
    llm_factory: LlmProviderFactory
    agents: AgentRegistry
    rag: RagService
    memory: ConversationMemoryService
    graph_engine: StatefulGraphEngine
    mcp_server: NativeMcpServer
    external_mcp: ExternalMcpRegistry
    alerts: CentralErrorAlertService
    system_graph: SystemArchitectureService


def build_container(db_path: str | None = None, reload_settings: bool = False) -> PlatformContainer:
    settings = get_settings(reload=reload_settings)
    repo = SqlitePlatformRepository(db_path or settings.sqlite_fallback_path)
    metrics = MetricsRegistry()
    alerts = CentralErrorAlertService()
    rate_limiter = BoundedRateLimiter(window_seconds=60.0, max_keys=5000)
    event_bus = AsyncEventBus()
    workers = BackgroundTaskRunner()
    platform = PlatformService(repo)
    webhooks = WebhookService(repo, metrics, allowed_hosts=settings.mcp_allowed_hosts)
    llm_factory = LlmProviderFactory(settings)
    agents = AgentRegistry()
    rag = RagService(repo, metrics)
    memory = ConversationMemoryService(repo)
    graph_engine = StatefulGraphEngine(repo, event_bus, metrics)
    mcp_server = NativeMcpServer(agents=agents, rag=rag, platform=platform, metrics=metrics)
    external_mcp = ExternalMcpRegistry(allowed_hosts=settings.mcp_allowed_hosts)
    system_graph = SystemArchitectureService(
        agents=agents,
        external_mcp=external_mcp,
        event_bus=event_bus,
        allowed_hosts=settings.mcp_allowed_hosts,
    )
    system_graph.discover_components(actor="fastapi-boot")

    return PlatformContainer(
        settings=settings,
        repo=repo,
        metrics=metrics,
        rate_limiter=rate_limiter,
        event_bus=event_bus,
        workers=workers,
        platform=platform,
        webhooks=webhooks,
        llm_factory=llm_factory,
        agents=agents,
        rag=rag,
        memory=memory,
        graph_engine=graph_engine,
        mcp_server=mcp_server,
        external_mcp=external_mcp,
        alerts=alerts,
        system_graph=system_graph,
    )
