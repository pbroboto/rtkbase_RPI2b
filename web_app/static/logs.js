function actionFormatter (value,row,index) {
    
    return value
}

window.operateEvents = {
    'click #log_delete': function (e, value, row, index) {
        document.querySelector('#filename').textContent = row.name;
        $('#deleteModal').modal();
        //put filename inside button attribute data.row to get it when the user
        // click on the confirm delete button.
        $('#confirm-delete-button').data.row = row;
        //document.getElementById("confirm-delete-button").dataset.row = row.name;
    },
    'click #log_edit': function(e, value, row, index) {
        e.preventDefault();
        var marker = document.getElementById("marker-name").value.trim();
        if (marker && !/^[A-Za-z0-9_-]{1,60}$/.test(marker)) {
            document.getElementById("rinex-msg").textContent = "Marker name: use only letters, digits, '-' and '_' (max 60 characters)";
            return;
        }
        if (window.rinexBusy) {
            document.getElementById("rinex-msg").textContent = "A conversion is already running, please wait...";
            return;
        }
        try { localStorage.setItem("rinex_marker_name", marker); } catch (err) {}
        window.rinexBusy = true;
        document.getElementById("rinex-spin").style.display = "inline-block";
        document.body.style.cursor = "progress";
        document.getElementById("rinex-msg").textContent = "Converting " + row.name + " to RINEX... (this can take several minutes for large files, please wait)";
        socket.emit("convert ppk log", {name: row.name, marker: marker});
    }
};

$('#confirm-delete-button').on("click", function (){
    socket.emit("delete log", $('#confirm-delete-button').data.row);
});

$(document).ready(function () {

    // SocketIO namespace:
    namespace = "/test";

    // initiate SocketIO connection
    socket = io.connect(namespace);

    // say hello on connect
    socket.on("connect", function () {
        socket.emit("browser connected", {data: "I'm connected"});
    });

    //console.log("log.js Asking for the available logs");
    socket.emit("get logs list");

    socket.on('disconnect', function(){
        console.log('disconnected');
    });

    // Marker name: same saved value as the GNSS Logs page, saved as it is typed
    var markerInput = document.getElementById("marker-name");
    try { markerInput.value = localStorage.getItem("rinex_marker_name") || ""; } catch (err) {}
    markerInput.addEventListener("input", function () {
        try { localStorage.setItem("rinex_marker_name", markerInput.value.trim()); } catch (err) {}
    });

       // ################" TABLE ##########################"

    socket.on('available logs', function(msg){
        //console.log("New log list available");
        
        var actionDownloadElt = document.createElement("a");
        actionDownloadElt.href = "#";
        actionDownloadElt.setAttribute("title", "download");
        actionDownloadElt.setAttribute("id", "log_download")
        actionDownloadElt.classList.add("mx-1");
            var downloadImg = document.createElement("img");
            downloadImg.setAttribute("src", "../static/images/download.svg");
            downloadImg.setAttribute("alt", "download");
            downloadImg.setAttribute("title", "Download");
            downloadImg.setAttribute("width", "25");
            downloadImg.setAttribute("height", "25");
        actionDownloadElt.appendChild(downloadImg);

        var actionEditElt = document.createElement("a");
        actionEditElt.href = "#";
        actionEditElt.setAttribute("title", "Convert to Rinex");
        actionEditElt.setAttribute("id", "log_edit")
        actionEditElt.classList.add("mx-1");
            var editImg = document.createElement("img");
            editImg.setAttribute("src", "../static/images/pencil.svg");
            editImg.setAttribute("alt", "edit");
            editImg.setAttribute("title", "Convert to Rinex");
            editImg.setAttribute("width", "25");
            editImg.setAttribute("height", "25");
        actionEditElt.appendChild(editImg);

        var actionDeleteElt = document.createElement("a");
        actionDeleteElt.href = "#";
        actionDeleteElt.setAttribute("title", "delete");
        actionDeleteElt.setAttribute("id", "log_delete");
        actionDeleteElt.setAttribute("data-toggle", "modal")
        actionDeleteElt.classList.add("mx-1");
            var deleteImg = document.createElement("img");
            deleteImg.setAttribute("src", "../static/images/trash.svg");
            deleteImg.setAttribute("alt", "delete");
            deleteImg.setAttribute("title", "Delete");
            deleteImg.setAttribute("width", "25");
            deleteImg.setAttribute("height", "25");
        actionDeleteElt.appendChild(deleteImg);

        // Adding icons for file's actions
        for (log of msg) {
            actionDownloadElt.href = "/logs/download/" + log.name
            //some download examples : https://pythonise.com/series/learning-flask/sending-files-with-flask
            // pencil = convert to RINEX and download; only raw RTCM3 logs can be converted
            log['actions'] = actionDownloadElt.outerHTML + (log.format === "RTCM3" ? actionEditElt.outerHTML : "") + actionDeleteElt.outerHTML;
        }

        // Updating the table content
        $('#logtable').bootstrapTable('removeAll');
        
        $('#logtable').bootstrapTable('load', msg);
        //var zz = $('#logtable').bootstrapTable('getData');
        //console.log(" table data : ");
        //console.log(zz);
        })

       // ################" SOCKETS ##########################"
   
       function downloadURI(uri, name) {
            var link = document.createElement("a");
            // If you don't know the name or want to use
            // the webserver default set name = ''
            link.setAttribute('download', name);
            link.href = uri;
            document.body.appendChild(link);
            link.click();
            link.remove();
            };

        // server returns the RINEX zip: hand it to the browser (user's download folder)
        socket.on('ppk log converted', function(msg){
            var data = JSON.parse(msg);
            var msgElt = document.getElementById("rinex-msg");
            window.rinexBusy = false;
            document.getElementById("rinex-spin").style.display = "none";
            document.body.style.cursor = "";
            if (data.result === "ok") {
                msgElt.textContent = "RINEX ready: " + data.file + " (" + data.epochs + " epochs), downloading..." +
                    (data.nav ? "" : " Warning: no navigation data in this log, so no .P file.");
                downloadURI("/logs/download/" + encodeURIComponent(data.file), data.file);
            } else {
                msgElt.textContent = "RINEX conversion failed for " + data.name + ": " + data.msg;
            }
            socket.emit("get logs list");
        });

})