const canvas = document.getElementById("gameCanvas");
const context = canvas.getContext("2d");

context.fillStyle = "#f3e5c2";
context.fillRect(0, 0, canvas.width, canvas.height);

context.fillStyle = "#4a3a20";
context.font = "700 64px Georgia";
context.textAlign = "center";
context.textBaseline = "middle";
context.fillText("ANCIENT MECHANISM", canvas.width / 2, canvas.height / 2);
