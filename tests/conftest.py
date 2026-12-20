import logging
import sys
import tempfile
import types

# Decky Loader injects `decky` at runtime; stand in for the parts the plugin uses.
# This has to happen before any test module imports the plugin.
decky = types.ModuleType("decky")


async def emit(event: str, *args: object) -> None:
    pass


vars(decky).update(
    logger=logging.getLogger("decky"),
    DECKY_PLUGIN_RUNTIME_DIR=tempfile.gettempdir(),
    emit=emit,
)
sys.modules["decky"] = decky
