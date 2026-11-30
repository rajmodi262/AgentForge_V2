"""Phantom Hunter — shared SQLAlchemy models: users and the audit trail.

The Phantom tables live in app/phantom/models.py.
"""

import uuid
from datetime import datetime, timezone
from sqlalchemy import (
    Column, String, Integer, DateTime, Boolean,
    JSON, TypeDecorator, CHAR, Index,
)
from app.database import Base


def utcnow():
    return datetime.now(timezone.utc)


def new_uuid():
    return uuid.uuid4()


class GUID(TypeDecorator):
    """Platform-independent UUID type.
    Uses PostgreSQL's UUID type when available, otherwise CHAR(32).
    """
    impl = CHAR(32)
    cache_ok = True

    def process_bind_param(self, value, dialect):
        if value is not None:
            if isinstance(value, uuid.UUID):
                return value.hex
            return uuid.UUID(str(value)).hex
        return value

    def process_result_value(self, value, dialect):
        if value is not None:
            if not isinstance(value, uuid.UUID):
                return uuid.UUID(value)
        return value


# ─────────────────────────────── Mixins ───────────────────────────────


class TimestampMixin:
    """Adds created_at and updated_at to any model."""
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class SoftDeleteMixin:
    """Adds soft-delete capability to any model.
    
    Instead of physically removing rows, we set is_deleted=True
    and record deleted_at. All queries should filter on is_deleted=False.
    """
    is_deleted = Column(Boolean, default=False, nullable=False, index=True)
    deleted_at = Column(DateTime(timezone=True), nullable=True)


# ─────────────────────────────── Core Models ───────────────────────────────


class User(Base, TimestampMixin, SoftDeleteMixin):
    __tablename__ = "users"

    id = Column(GUID, primary_key=True, default=new_uuid)
    email = Column(String(255), unique=True, nullable=False, index=True)
    password_hash = Column(String(255), nullable=False)
    name = Column(String(255))
    role = Column(String(50), default="editor")  # viewer | editor | admin | owner

    def __repr__(self):
        return f"<User {self.email} [{self.role}]>"


class AuditLog(Base, TimestampMixin):
    """Enterprise audit trail for compliance and security.
    
    Automatically captures all mutating API calls with
    user context, IP address, and resource details.
    """
    __tablename__ = "audit_logs"
    __table_args__ = (
        Index("ix_audit_logs_user", "user_id"),
        Index("ix_audit_logs_action", "action"),
        Index("ix_audit_logs_resource", "resource_type", "resource_id"),
        Index("ix_audit_logs_created", "created_at"),
    )

    id = Column(GUID, primary_key=True, default=new_uuid)
    user_id = Column(String(100), nullable=True, index=True)
    action = Column(String(100), nullable=False)     # "create_project", "run_workflow", etc.
    resource_type = Column(String(50))               # "project", "workflow", "user"
    resource_id = Column(String(100))
    ip_address = Column(String(45))                  # IPv4/IPv6
    user_agent = Column(String(500))
    details = Column(JSON, nullable=True)            # Extra context
    status_code = Column(Integer, nullable=True)

    def __repr__(self):
        return f"<AuditLog {self.action} by={self.user_id}>"
