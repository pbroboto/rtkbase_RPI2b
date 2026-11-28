// rinex_form.js — marker name + antenna height / offsets for the RINEX conversion (PPK Logs and GNSS Logs).
// Marker name is kept in the browser; the antenna values are kept in settings.conf (saved when a conversion starts).

function rxNum(id) {
    var v = parseFloat(document.getElementById(id).value);
    return isNaN(v) ? 0 : v;
}

// Delta H (m) written to RINEX = height to the ARP + L1 offset. The ARP height is the vertical height, or computed from a slant measurement to the SHMP plate edge:
// H = sqrt(slant^2 - R^2) - v   (R = plate radius, v = plate height above the ARP (0 for the SHMP))
function rxDeltaH() {
    var mode = document.querySelector('input[name="rx-mode"]:checked').value;
    var h = rxNum("rx-height"), l1 = rxNum("rx-l1") / 1000;
    if (mode === "vertical") return h + l1;
    var r = rxNum("rx-radius") / 1000, v = rxNum("rx-voff") / 1000;
    if (h <= r) return NaN;
    return Math.sqrt(h * h - r * r) - v + l1;
}

function rxUpdate() {
    var slant = document.getElementById("rx-mode-s").checked;
    document.getElementById("rx-slant-fields").style.display = slant ? "flex" : "none";
    var h = rxDeltaH();
    document.getElementById("rx-delta-out").textContent = isNaN(h) || h < 0 ? "check the slant values" :
        h.toFixed(4) + " / " + rxNum("rx-east").toFixed(4) + " / " + rxNum("rx-north").toFixed(4) + " m";
}

// Returns {marker, ant} to send to the server, or {error: "..."}.
function rinexFormRead() {
    var marker = document.getElementById("marker-name").value.trim();
    if (marker && !/^[A-Za-z0-9_-]{1,60}$/.test(marker)) {
        return {error: "Marker name: use only letters, digits, '-' and '_' (max 60 characters)"};
    }
    var h = rxDeltaH();
    if (isNaN(h) || h < 0) return {error: "Antenna height: the slant length must be longer than the rim radius, and the result must not be negative"};
    try { localStorage.setItem("rinex_marker_name", marker); } catch (err) {}
    return {marker: marker, ant: {
        mode: document.querySelector('input[name="rx-mode"]:checked').value,
        height: rxNum("rx-height"),
        radius: rxNum("rx-radius") / 1000,
        voff: rxNum("rx-voff") / 1000,
        l1: rxNum("rx-l1") / 1000,
        east: rxNum("rx-east"),
        north: rxNum("rx-north")
    }};
}

function rinexFormInit(socket) {
    var markerInput = document.getElementById("marker-name");
    try { markerInput.value = localStorage.getItem("rinex_marker_name") || ""; } catch (err) {}
    markerInput.addEventListener("input", function () {
        try { localStorage.setItem("rinex_marker_name", markerInput.value.trim()); } catch (err) {}
    });
    ["rx-mode-v", "rx-mode-s", "rx-height", "rx-radius", "rx-voff", "rx-l1", "rx-east", "rx-north"].forEach(function (id) {
        document.getElementById(id).addEventListener("input", rxUpdate);
        document.getElementById(id).addEventListener("change", rxUpdate);
    });
    socket.on("rinex options", function (msg) {
        var o = typeof msg === "string" ? JSON.parse(msg) : msg;
        document.getElementById(o.mode === "slant" ? "rx-mode-s" : "rx-mode-v").checked = true;
        document.getElementById("rx-height").value = o.height;
        document.getElementById("rx-radius").value = +(o.radius * 1000).toFixed(2);
        document.getElementById("rx-voff").value = +(o.voff * 1000).toFixed(2);
        document.getElementById("rx-l1").value = +(o.l1 * 1000).toFixed(2);
        document.getElementById("rx-east").value = o.east;
        document.getElementById("rx-north").value = o.north;
        rxUpdate();
    });
    socket.on("connect", function () { socket.emit("get rinex options"); });
    rxUpdate();
}
