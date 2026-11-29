# RINEX feature: hand-off notes for the "OPZ3 + UM980" project

Written 2026-11-29 from the Raspberry Pi 2B project (`rtkbase_RPI2b`, version `3.2.0-rpi2.1`, tag
`v3.2.0-rpi2.1`, head `9c5d641`). Goal: bring the same "Convert to RINEX" feature to the Orange Pi Zero 3 +
Unicore UM980 version. Everything below was tested on the Pi 2B with a real UM980; nothing was run on the OPZ3 yet.

Repo: `https://github.com/pbroboto/rtkbase_RPI2b` (branch `main`). Fuller notes: `RPi2B_DEVELOPMENT.md`
(section "Feature — Convert to RINEX") and `CHANGELOG.md`.

## What the feature does

- **GNSS Logs page:** pencil on a raw UM980 log (`GNSS_<timestamp>.bin`, Unicore OBSVMB binary) converts it to
  RINEX 3.04, zips `<stem>.yyO` (observations) and `<stem>.yyP` (mixed navigation, only if non-empty) and the
  browser downloads `<stem>_RINEX.zip` to the user's Download folder.
- **PPK Logs page:** same, but the source is the `.rtcm3` log. Pencil only on RTCM3 rows. RINEX rows and
  `*_RINEX.zip` are hidden from the list.
- `yy` = two-digit year of the first observation (`.26O`, next year `.27O`). Never use `.obs` for RINEX
  (ambiguous): raw logs are `.bin`.
- Shared form on both pages: marker name (browser localStorage), antenna height (vertical to the ARP, or slant to
  the CHCNav SHMP plate edge), L1 offset, E/N offsets. Written as RINEX `ANTENNA: DELTA H/E/N`.
  Delta H = ARP height + L1 offset. Antenna type comes from the existing `antenna_info` setting.
- Spinner and busy cursor while converting; one conversion at a time; repeat clicks ignored.

## Files (commits `3327338` … `47a8f5f`)

| File | Change |
|---|---|
| `web_app/server.py` | All backend code (GNSS section near the end of the file, see below) |
| `web_app/LogManager.py` | `updateAvailableLogs` skips RINEX rows and `*_RINEX.zip` |
| `web_app/static/rinex_form.js` (new) | Shared form logic: marker (localStorage), height maths preview, `rinexFormRead()` |
| `web_app/templates/_rinex_form.html` (new) | Shared form markup, `{% include %}`d by both pages |
| `web_app/static/gnss_logs.js`, `templates/gnss_logs.html` | Pencil on `.bin`/`.obs` rows, auto-download, spinner |
| `web_app/static/logs.js`, `templates/logs.html` | PPK pencil (RTCM3 rows only), removed the old preset dialog, spinner |
| `receiver_cfg/Unicore_UM980_rtcm3.cfg` | Ephemeris/ionosphere logs on COM1 (see receiver section) |
| `settings.conf.default`, `CHANGELOG.md` | Version `3.2.0-rpi2.1`, `checkpoint_version=0` |

Backend pieces in `server.py` (search by name): `_llh_to_ecef_plain`, `_rinex_header_options(marker, delta)`,
`RINEX_ANT_DEFAULTS` / `_rinex_ant_load` / `_rinex_ant_parse` / `getRinexOptions`, `_spawn_and_wait`,
`gnssLogNameOk`, `_make_rinex_zip`, `_check_marker`, `_remove_old_rinex_zips`, `_convert_gnss_log`,
`_convert_ppk_log`, socket events `convert gnss log`, `convert ppk log`, `get rinex options`, plus
`getGnssLogsList` (sends `default_marker`).

Socket events: browser → server `convert gnss log` / `convert ppk log` with `{name, marker, ant:{mode,height,radius,voff,l1,east,north}}`;
server → browser `gnss log converted` / `ppk log converted` with `{result, file, epochs, nav}` or `{result:"error", msg}`;
`get rinex options` → `rinex options`.

Prerequisite in this fork: the GNSS Logs page and logger (`startGnssLogging` / `stopGnssLogging`, `GNSS_DEVICE`,
`GNSS_BAUD`, `GNSS_LOG_DIR` from `[local_storage]` `gnss_device` / `gnss_baud`) came from earlier custom work and are
not part of the RINEX commits. Check whether the OPZ3 repo has them. The logger writes with
`str2str -in serial://<dev>:<baud> -out file://GNSS_<ts>.bin`.

## Converter: `convbin` (RTKLIB-EX)

- Command: `convbin -r <unicore|rtcm3> -v 3.04 -od -os -oi -ot <header opts> [-ro <opts>] -o <tmp>/<stem>.rnxobs -n <tmp>/<stem>.nav <src>`
  then rename to `.yyO` / `.yyP` (nav only if non-empty), zip, delete the temp dir.
- **Always pass `-o` and `-n`.** Without `-o`, convbin writes the RINEX over a file with the same stem as the raw
  log (this clobbered a `.obs` once).
- Header options used: `-hc` (comments, can repeat), `-hm` marker, `-hr` receiver, `-ha` antenna (`0000/<antenna_info>`),
  `-hp X/Y/Z` ECEF, `-hd H/E/N`.
- Binary: this repo bundles `tools/bin/RTKLIB-2.5.0/<arch>/convbin` (armv7l, aarch64, armv6l). The armv7l 2.5.0
  build decodes Unicore (`-r unicore`) and supports `-hd` / `-ht`. **On the OPZ3 check the aarch64 build**:
  `convbin '-?' | grep -iE "unicore|-hd"` (quote the `?` in zsh). If it lacks `unicore`, build RTKLIB-EX 2.5.1 with
  CMake (`cmake .. && make convbin`; the old `app/*/gcc` makefiles are deprecated).
- ECEF: plain-Python WGS84 from `position` in `settings.conf` (`lat lon height`). Not pyproj/`coordinate_utils`
  (a pyproj call can stall inside the gevent worker). Open question: whether the stored height is ellipsoidal or
  orthometric (a geoid-offset error in APPROX POSITION only).
- The header fields `MARKER TYPE`, `MARKER NUMBER`, `OBSERVER / AGENCY` are left blank (convbin has `-ht`, `-hn`, `-ho`).

## Gotchas learned the hard way (keep these)

1. **Gunicorn worker timeout.** Counting epochs in a 100–200 MB RINEX file and zipping it blocked the gevent worker
   longer than gunicorn's 30 s, so the worker was SIGKILLed ("WORKER TIMEOUT") right after convbin finished and the page
   never got its result. Fix: epoch counting and zipping run in small steps with `time.sleep(0.01)`. Keep this on any
   board. A faster board will mask it, so do not remove it.
2. **Subprocess:** use `os.posix_spawn` + `waitpid` polling (`_spawn_and_wait`), not a plain `subprocess.Popen`,
   under the gevent worker. Convbin timeout 1800 s. Work folder is `.rinex_*` next to the logs (on the log drive, not the SD
   card); stale ones older than 1 h are removed at the next conversion.
3. **Downloads:** the zip is a hand-over file, replaced at each conversion. The routes `/gnss_logs/download/<f>`
   and `/logs/download/<f>` already exist (login required). The browser download is a temporary `<a download>` click.
4. **Marker name** is saved on every keystroke (not only on convert) and restored on page load; a previous version lost it.
5. **Pencil only on convertible rows** (`.bin`/`.obs` on GNSS Logs, RTCM3 on PPK Logs). The original RTKBase showed it on every row.
6. **Wording:** the pencil title is "Convert to Rinex" on both pages.
7. **Speed on the Pi 2B:** a 40 MB RTCM3 log takes about 1.5 min in convbin plus the zip; a 90–230 MB `.bin` many minutes. The OPZ3 should be faster.
8. A saved value in `settings.conf` overrides the form's defaults (R 120 mm, v 0, L1 51 mm), so a changed default does not show on a station that has already saved values.

## Receiver (Unicore UM980): ephemeris for the `.yyP`

- The `.bin` log only holds what the receiver outputs on its COM port. It needs navigation messages for a `.yyP`.
  `receiver_cfg/Unicore_UM980_rtcm3.cfg` now has, after `OBSVMB COM1 1`: `GPSEPHB`, `BDSEPHB`, `BD3EPHB`, `GLOEPHB`,
  `GALEPHB`, `GPSIONB`, `BDSIONB`, `BD3IONB`, `GALIONB`, each `COM1 120`.
- On the Pi 2B they were sent **once by hand** (the logger on COM1 = `/dev/ttyUSB0` stopped):
  `printf "<LOG> COM1 120\r\n" > /dev/ttyUSB0` for each, then `printf "SAVECONFIG\r\n" > /dev/ttyUSB0`. Not needed per log.
  Without `SAVECONFIG` they are lost on a receiver power cycle (not yet confirmed that they survive one).
- **Never run `configure-gnss` on a live station:** `CONFIG SIGNALGROUP 2` resets the receiver and the
  `str2str_tcp` service runs it on start. On the Pi 2B station (Onocoy) one hour of downtime costs about half a day of earnings.
- Quick check of what a `.bin` contains (id 12 = OBSVMB, other ids = ephemeris):
  ```python
  import collections
  d = open('GNSS_xxx.bin', 'rb').read()
  c = collections.Counter(); i = d.find(b'\xaa\x44\xb5')
  while i != -1 and i + 6 < len(d):
      c[int.from_bytes(d[i+4:i+6], 'little')] += 1
      i = d.find(b'\xaa\x44\xb5', i + 3)
  print(c.most_common(12))
  ```
  Ephemeris is output every 120 s, so a log under 2 minutes cannot contain it. Log at least 5 minutes.
- The PPK (RTCM3) conversion already includes ephemeris, because RTCM carries it.

## Antenna height rules (so the form is not "fixed" wrongly)

- RINEX `DELTA H/E/N` is the height of the **ARP** above the marker plus E/N offsets. There is no field for the
  phase-centre offset in RINEX; it normally comes from the antenna model (ANTEX).
- The DIY antenna has no model (`ADVNULLANTENNA`), so the user chose to **add the L1 offset (51 mm) to H** and says so in a
  header COMMENT ("Delta H includes L1 offset 0.0510 m above ARP"). Do not also define the offset in TBC/Infinity.
- Slant to the SHMP plate: `H = sqrt(slant² − R²) − v`, R = plate radius (default 120 mm), v = plate height above the
  ARP (0, the plate is horizontal at the ARP). Then `+ L1`.
- Settings keys in `[main]` (metres): `rinex_height_mode`, `rinex_height`, `rinex_slant_radius`, `rinex_slant_voff`,
  `rinex_l1_offset`, `rinex_delta_e`, `rinex_delta_n`. Server recomputes H and validates ranges.

## Porting checklist for the OPZ3 + UM980 repo

1. Compare what already exists there: GNSS Logs page and logger, PPK Logs page, `LogManager.py`, `/logs/download`.
2. Copy or cherry-pick the files in the table above (diff against `3327338~1`). `server.py` is the big one (~290 lines added);
   merge by function name rather than by overwriting if the OPZ3 `server.py` differs.
3. Check paths and names that may differ on the OPZ3: log folders (`GNSS_LOG_DIR`, PPK `rtk.logm.log_path`), the
   `convbin` location (`shutil.which("convbin")` or `/usr/local/bin/convbin`), the service user, `gnss_device` (e.g.
   `ttyUSB0` vs an on-board UART), `[local_storage]` keys.
4. Verify the aarch64 `convbin` (see above).
5. Add the ephemeris lines to the OPZ3's receiver config and send them once by hand + `SAVECONFIG`.
6. Pick the fork version string (the Pi uses `3.2.0-rpi2.N`; no letter `b` in it because the update check cuts at the
   first `b`) and keep `checkpoint_version=0` so the UI never offers the upstream RTKBase update, which would overwrite the fork.

## Test checklist (what passed on the Pi 2B)

- PPK pencil on an RTCM3 log: zip with `.26O` + `.26P`, header has marker, ECEF, Delta H/E/N, receiver, version comment.
- GNSS Logs pencil on a `.bin` recorded for more than 5 minutes after the ephemeris lines were sent: zip with `.26O` + `.26P`;
  header lists G, R, E, J, S, C, I.
- Spinner shows, second click only shows "already running", the zip downloads, the marker and height values survive leaving the page.
- Not yet done: importing the zip in Trimble Business Center or Leica Infinity.

## Deploy without reinstall (as the service user), then restart the web service

```bash
cd /home/rtkbase/rtkbase/web_app && B=https://raw.githubusercontent.com/<owner>/<repo>/main/web_app
curl -fL -o server.py $B/server.py     # repeat for each changed file
sudo systemctl restart rtkbase_web     # does not interrupt the NTRIP stream
```

Then hard-refresh the browser (Ctrl+Shift+R). Bump `version=` in the live `settings.conf` with `sed -i` and restart.
