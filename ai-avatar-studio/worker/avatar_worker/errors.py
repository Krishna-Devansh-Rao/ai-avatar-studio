class WorkerError(Exception):
    """A failure that should be shown to the user as-is (actionable message)."""


class RecoverableError(WorkerError):
    """Transient failure (network, storage 5xx, provider rate limit). The job is re-queued automatically."""


class JobCanceled(Exception):
    """The user canceled the job while it was running."""


class EngineUnavailable(WorkerError):
    """An engine needed by this job is not installed/configured on this worker."""
