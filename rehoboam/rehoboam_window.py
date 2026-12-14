"""Native window and system tray for Rehoboam.

Qt instead of pywebview, because two things need it:

* **The icon.** Wayland compositors do not read a window icon; they match the
  window's app_id against a .desktop file of the same name and take the icon
  from there. QGuiApplication.setDesktopFileName("rehoboam") sets that app_id,
  which is why the window stops showing a generic placeholder.
* **The tray.** pywebview has no tray support at all. QSystemTrayIcon does, and
  letting the app live in the panel is the whole point of a background service.

Closing the window hides it; Quit lives in the tray menu.
"""
import sys

ICON_THEME_NAME = "org.rehoboam.hal-octopus"

DEFAULT_WIDTH = 1280
DEFAULT_HEIGHT = 860


def _icon_path() -> str:
    """The app icon, from the built web assets or the plasmoid package."""
    from pathlib import Path

    here = Path(__file__).resolve().parent
    for candidate in (
        here / "static" / "icon.png",
        here.parent / "plasma" / "hal-octopus" / "icon.png",
        here / "icon.png",
    ):
        if candidate.is_file():
            return str(candidate)
    return ""


def available() -> bool:
    """True when a Qt WebEngine window can actually be created."""
    try:
        import qtpy  # noqa: F401
        from qtpy.QtWebEngineWidgets import QWebEngineView  # noqa: F401
    except Exception:
        return False
    return True


def run(url: str, start_hidden: bool = False, title: str = "Rehoboam") -> int:
    """Show the app in a window with a tray icon. Returns the Qt exit code."""
    from qtpy.QtCore import QUrl
    from qtpy.QtGui import QGuiApplication, QIcon
    from qtpy.QtWidgets import QApplication, QMainWindow, QMenu, QSystemTrayIcon
    from qtpy.QtWebEngineWidgets import QWebEngineView

    # The app_id Wayland matches against rehoboam.desktop. Set before QApplication.
    QGuiApplication.setDesktopFileName("rehoboam")

    app = QApplication.instance() or QApplication(sys.argv)
    app.setApplicationName(title)
    app.setApplicationDisplayName(title)
    app.setQuitOnLastWindowClosed(False)  # the tray owns the lifetime

    # Prefer the themed name installed by install.sh: Plasma then scales it for
    # the panel and recolours with the theme. Fall back to the raw PNG.
    icon = QIcon.fromTheme(ICON_THEME_NAME)
    if icon.isNull() and _icon_path():
        icon = QIcon(_icon_path())

    view = QWebEngineView()
    view.setUrl(QUrl(url))
    view.setWindowIcon(icon)

    window = QMainWindow()
    window.setWindowTitle(title)
    window.setWindowIcon(icon)
    window.setCentralWidget(view)
    window.resize(DEFAULT_WIDTH, DEFAULT_HEIGHT)

    tray_available = QSystemTrayIcon.isSystemTrayAvailable()
    tray = None
    if tray_available and not icon.isNull():
        tray = QSystemTrayIcon(icon, app)
        tray.setToolTip(title)

        menu = QMenu()
        show_action = menu.addAction("Open Rehoboam")
        quit_action = menu.addAction("Quit")
        tray.setContextMenu(menu)

        def show_window():
            window.showNormal()
            window.raise_()
            window.activateWindow()

        show_action.triggered.connect(show_window)
        quit_action.triggered.connect(app.quit)

        def on_activated(reason):
            # Left click toggles: a tray-resident app should not need the menu.
            if reason == QSystemTrayIcon.ActivationReason.Trigger:
                if window.isVisible():
                    window.hide()
                else:
                    show_window()

        tray.activated.connect(on_activated)
        tray.show()

    def on_close(event):
        if tray is not None:
            event.ignore()
            window.hide()
            tray.showMessage(title, "Still running in the tray.", icon, 2000)
        else:
            event.accept()

    window.closeEvent = on_close

    # Keep references alive for the lifetime of app.exec().
    window._rehoboam_tray = tray
    window._rehoboam_view = view

    if not start_hidden or tray is None:
        window.show()

    return app.exec()
