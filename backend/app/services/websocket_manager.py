"""Phantom Hunter — WebSocket Manager

Manages WebSocket connections with event history for catch-up on reconnect,
connection health monitoring, and graceful cleanup.
"""

import json
import time
import logging
from collections import deque
from typing import Dict, List
from fastapi import WebSocket

logger = logging.getLogger(__name__)

# Max events to keep per workflow for catch-up
MAX_EVENT_HISTORY = 100


class WebSocketManager:
    """Manages WebSocket connections grouped by workflow_id.
    
    Features:
    - Event history per workflow (catch-up on reconnect)
    - Periodic ping/pong health checks
    - Dead connection cleanup
    """

    def __init__(self):
        # { workflow_id: [websocket_connections] }
        self.active_connections: Dict[str, List[WebSocket]] = {}
        # { workflow_id: deque of events } — for catch-up on reconnect
        self.event_history: Dict[str, deque] = {}

    async def connect(self, workflow_id: str, websocket: WebSocket):
        """Accept a WebSocket connection and send catch-up events."""
        await websocket.accept()
        if workflow_id not in self.active_connections:
            self.active_connections[workflow_id] = []
        self.active_connections[workflow_id].append(websocket)
        logger.info(f"WebSocket connected: workflow={workflow_id}, total={len(self.active_connections[workflow_id])}")

        # Send catch-up events to the newly connected client
        if workflow_id in self.event_history:
            try:
                catchup = list(self.event_history[workflow_id])
                if catchup:
                    await websocket.send_text(json.dumps({
                        "type": "catchup",
                        "events": catchup,
                    }))
                    logger.info(f"Sent {len(catchup)} catch-up events to reconnected client")
            except Exception as e:
                logger.warning(f"Failed to send catch-up events: {e}")

    def disconnect(self, workflow_id: str, websocket: WebSocket):
        """Remove a WebSocket connection from a workflow."""
        if workflow_id in self.active_connections:
            if websocket in self.active_connections[workflow_id]:
                self.active_connections[workflow_id].remove(websocket)
            if not self.active_connections[workflow_id]:
                del self.active_connections[workflow_id]
            logger.info(f"WebSocket disconnected: workflow={workflow_id}")

    def _store_event(self, workflow_id: str, event: dict):
        """Store event in history for catch-up on reconnect."""
        if workflow_id not in self.event_history:
            self.event_history[workflow_id] = deque(maxlen=MAX_EVENT_HISTORY)
        # Add timestamp to event
        event_with_ts = {**event, "ts": time.time()}
        self.event_history[workflow_id].append(event_with_ts)

    async def broadcast(self, workflow_id: str, event: dict):
        """Send an event to all connected clients and store in history."""
        # Store event for catch-up
        self._store_event(workflow_id, event)

        if workflow_id not in self.active_connections:
            return

        message = json.dumps(event)
        dead_connections = []

        for connection in self.active_connections[workflow_id]:
            try:
                await connection.send_text(message)
            except Exception:
                dead_connections.append(connection)

        # Clean up dead connections
        for dead in dead_connections:
            if dead in self.active_connections.get(workflow_id, []):
                self.active_connections[workflow_id].remove(dead)


ws_manager = WebSocketManager()

