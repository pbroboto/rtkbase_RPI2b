// gnss_logs.js — GNSS Logger frontend logic
// RTKBase V3 — Prajuab custom implementation
// Handles start/stop OBSVMB logging from UM980 COM2 via /dev/ttyUSB0

var socket;
var isLogging = false;

// ── Action formatter for bootstrap-table ──────────────────────────────────────

function actionFormatter(value, row, index) {
    return value;
}

// Marker name typed by the user (RINEX header MARKER NAME). Remembered in the browser only.
function getMarkerName() {
    return document.getElementById("marker-name").value.trim();
}

window.operateEvents = {
    'click #gnsslog_convert': function (e, value, row, index) {
        e.preventDefault();
        var marker = getMarkerName();
        if (marker && !/^[A-Za-z0-9_-]{1,60}$/.test(marker)) {
            document.getElementById("logging-msg").textContent = "Marker name: use only letters, digits, '-' and '_' (max 60 characters)";
            return;
        }
        if (window.rinexBusy) {
            document.getElementById("logging-msg").textContent = "A conversion is already running, please wait...";
            return;
        }
        try { localStorage.setItem("rinex_marker_name", marker); } catch (err) {}
        window.rinexBusy = true;
        document.getElementById("rinex-spin").style.display = "inline-block";
        document.body.style.cursor = "progress";
        document.getElementById("logging-msg").textContent = "Converting " + row.name + " to RINEX... (this can take a while for large files)";
        socket.emit("convert gnss log", {name: row.name, marker: marker});
    },
    'click #gnsslog_delete': function (e, value, row, index) {
        document.querySelector('#filename').textContent = row.name;
        $('#deleteModal').modal();
        $('#confirm-delete-button').data.row = row;
    }
};

$('#confirm-delete-button').on("click", function () {
    socket.emit("delete gnss log", $('#confirm-delete-button').data.row);
});

// ── Logging controls ──────────────────────────────────────────────────────────

function startLogging() {
    socket.emit("start gnss logging");
    document.getElementById("logging-msg").textContent = "Starting logger...";
}

function stopLogging() {
    socket.emit("stop gnss logging");
    document.getElementById("logging-msg").textContent = "Stopping logger...";
}

function setLoggingState(active, msg) {
    isLogging = active;
    var badge = document.getElementById("logging-status-badge");
    var startBtn = document.getElementById("start-logging-btn");
    var stopBtn = document.getElementById("stop-logging-btn");
    var msgElt = document.getElementById("logging-msg");

    if (active) {
        badge.className = "badge badge-danger";
        badge.textContent = "● Recording";
        startBtn.style.display = "none";
        stopBtn.style.display = "inline-block";
    } else {
        badge.className = "badge badge-secondary";
        badge.textContent = "Stopped";
        startBtn.style.display = "inline-block";
        stopBtn.style.display = "none";
    }
    if (msg) {
        msgElt.textContent = msg;
    }
}

// ── Document ready ────────────────────────────────────────────────────────────

$(document).ready(function () {

    namespace = "/test";
    socket = io.connect(namespace);

    // Marker name: restore the saved one at once, and save every edit as it is typed
    // (before, it was saved only when RINEX was clicked, so leaving the page lost it).
    var markerInput = document.getElementById("marker-name");
    try { markerInput.value = localStorage.getItem("rinex_marker_name") || ""; } catch (err) {}
    markerInput.addEventListener("input", function () {
        try { localStorage.setItem("rinex_marker_name", markerInput.value.trim()); } catch (err) {}
    });

    socket.on("connect", function () {
        socket.emit("browser connected", {data: "I'm connected"});
        // Get current logging status and file list on page load
        socket.emit("get gnss logging status");
        socket.emit("get gnss logs list");
    });

    socket.on('disconnect', function () {
        console.log('disconnected');
    });

    // ── Logging status response ───────────────────────────────────────────────

    socket.on("gnss logging status", function (msg) {
        var data = JSON.parse(msg);
        if (data.active) {
            setLoggingState(true, "Logging to: " + data.filename);
        } else {
            setLoggingState(false, "");
        }
    });

    socket.on("gnss logging started", function (msg) {
        var data = JSON.parse(msg);
        if (data.result === "ok") {
            setLoggingState(true, "Logging to: " + data.filename);
        } else {
            setLoggingState(false, "Error: " + data.msg);
        }
    });

    socket.on("gnss logging stopped", function (msg) {
        var data = JSON.parse(msg);
        setLoggingState(false, "Stopped. File saved: " + data.filename);
        // Refresh file list after stop
        socket.emit("get gnss logs list");
    });

    // ── File list ─────────────────────────────────────────────────────────────

    socket.on("available gnss logs", function (msg) {

        var actionDeleteElt = document.createElement("a");
        actionDeleteElt.href = "#";
        actionDeleteElt.setAttribute("title", "delete");
        actionDeleteElt.setAttribute("id", "gnsslog_delete");
        actionDeleteElt.setAttribute("data-toggle", "modal");
        actionDeleteElt.classList.add("mx-1");
            var deleteImg = document.createElement("img");
            deleteImg.setAttribute("src", "../static/images/trash.svg");
            deleteImg.setAttribute("alt", "delete");
            deleteImg.setAttribute("title", "Delete");
            deleteImg.setAttribute("width", "25");
            deleteImg.setAttribute("height", "25");
        actionDeleteElt.appendChild(deleteImg);

        var actionDownloadElt = document.createElement("a");
        actionDownloadElt.href = "#";
        actionDownloadElt.setAttribute("title", "download");
        actionDownloadElt.setAttribute("id", "gnsslog_download");
        actionDownloadElt.classList.add("mx-1");
            var downloadImg = document.createElement("img");
            downloadImg.setAttribute("src", "../static/images/download.svg");
            downloadImg.setAttribute("alt", "download");
            downloadImg.setAttribute("title", "Download");
            downloadImg.setAttribute("width", "25");
            downloadImg.setAttribute("height", "25");
        actionDownloadElt.appendChild(downloadImg);

        // "RINEX" button: only for raw logs (.bin, or older .obs), not for the converted zip files
        var actionConvertElt = document.createElement("a");
        actionConvertElt.href = "#";
        actionConvertElt.setAttribute("title", "Convert to Rinex");
        actionConvertElt.setAttribute("id", "gnsslog_convert");
        actionConvertElt.classList.add("mx-1");
            // same pencil icon and wording as the PPK Logs page
            var convertImg = document.createElement("img");
            convertImg.setAttribute("src", "../static/images/pencil.svg");
            convertImg.setAttribute("alt", "convert to Rinex");
            convertImg.setAttribute("title", "Convert to Rinex");
            convertImg.setAttribute("width", "25");
            convertImg.setAttribute("height", "25");
        actionConvertElt.appendChild(convertImg);

        // default marker name from the server (NTRIP mountpoint), unless the user already typed one
        var markerElt = document.getElementById("marker-name");
        if (!markerElt.value) {
            var saved = "";
            try { saved = localStorage.getItem("rinex_marker_name") || ""; } catch (err) {}
            markerElt.value = saved || msg.default_marker || "";
        }

        var files = msg.files;
        for (var log of files) {
            actionDownloadElt.href = "/gnss_logs/download/" + log.name;
            var convertible = /\.(bin|obs)$/.test(log.name);
            log['actions'] = (convertible ? actionConvertElt.outerHTML : "") + actionDownloadElt.outerHTML + actionDeleteElt.outerHTML;
        }

        $('#gnsslogtable').bootstrapTable('removeAll');
        $('#gnsslogtable').bootstrapTable('load', files);
    });

    socket.on("gnss log converted", function (msg) {
        var data = JSON.parse(msg);
        var msgElt = document.getElementById("logging-msg");
        window.rinexBusy = false;
        document.getElementById("rinex-spin").style.display = "none";
        document.body.style.cursor = "";
        if (data.result === "ok") {
            msgElt.textContent = "RINEX ready: " + data.file + " (" + data.epochs + " epochs), downloading..." +
                (data.nav ? "" : " Warning: no navigation data in this log, so no .P file. Enable the ephemeris logs (GPSEPHB, ...) on the receiver.");
            // hand the zip to the browser: it goes to the user's download folder
            var dl = document.createElement("a");
            dl.href = "/gnss_logs/download/" + encodeURIComponent(data.file);
            dl.setAttribute("download", data.file);
            document.body.appendChild(dl);
            dl.click();
            document.body.removeChild(dl);
        } else {
            msgElt.textContent = "RINEX conversion failed for " + data.name + ": " + data.msg;
        }
        socket.emit("get gnss logs list");
    });

    socket.on("gnss log deleted", function (msg) {
        socket.emit("get gnss logs list");
    });

});
