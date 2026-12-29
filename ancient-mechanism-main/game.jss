const canvas = document.getElementById("gameCanvas");
const context = canvas.getContext("2d");

const W = canvas.width;
const H = canvas.height;
const colors = {
  ink: "#171d19",
  deep: "#202923",
  stone: "#514b3c",
  stoneLight: "#81765a",
  gold: "#c5a35f",
  paleGold: "#ead7a6",
  text: "#e7dfc7",
  muted: "#a9a28d",
  teal: "#54766c",
  glow: "#e8bb67",
  panel: "#141a16",
  restored: "#86d9ad",
  restoredGlow: "#8bd4a3",
  hazard: "#9c4938",
  hazardPanel: "#542b25ee",
  hazardGlow: "#e36c49",
  hazardEdge: "#efbd75"
};

const mechanisms = [
  { id: "I", label: "TURN GEAR", type: "gear", x: 507, y: 360, position: 0, target: 2, activated: false },
  { id: "II", label: "SET DIAL", type: "dial", x: 773, y: 360, position: 0, target: 2, activated: false },
  { id: "III", label: "RELEASE SEAL", type: "seal", x: 640, y: 505, activated: false }
];
const LEVEL_TWO_DURATION = 60;
const MECHANISM_POSITION_COUNT = 4;
let selectedMechanism = 0;
const BLOCKER_LOCKOUT_DURATION = 1400;
const PLAYER_RADIUS = 12;
const BLOCKER_RADIUS = 15;
const PLAYER_BLOCKER_COLLISION_DISTANCE = PLAYER_RADIUS + BLOCKER_RADIUS;
const PLAYER_SPAWN = { x: 740, y: 520 };
const PLAYER_MOVEMENT_SPEED = 190;
const MOVEMENT_STEP_SECONDS = 1 / 60;
const MAX_FRAME_DELTA_SECONDS = 0.25;
const RESTORATION_FEEDBACK_DURATION = 700;
const COLLISION_PULSE_DURATION = 420;
let currentLevel = 1;
let timeRemaining = LEVEL_TWO_DURATION;
let level2StartedAt = 0;
let level2Expired = false;
let level2Complete = false;
let blockerLockoutUntil = 0;
let animationFrameId = null;
let feedbackAnimationFrameId = null;
let feedbackAnimationUntil = 0;
let lastFrameAt = 0;
let collisionFeedbackUntil = 0;
let collisionFeedbackStartedAt = 0;
let restorationFeedbackMechanismIndex = -1;
let restorationFeedbackStartedAt = 0;
let restorationFeedbackUntil = 0;
const movementKeys = new Set();
const player = { x: PLAYER_SPAWN.x, y: PLAYER_SPAWN.y, facing: -Math.PI / 2 };

const BLOCKER_PATROLS = [
  { points: [[405, 350], [438, 350], [462, 362], [484, 373]], speed: 30, offset: 0 },
  { points: [[875, 350], [842, 350], [818, 362], [796, 373]], speed: 30, offset: 40 },
  {
    points: [[505, 468], [548, 484], [590, 496], [628, 501], [652, 501], [690, 496], [732, 484], [775, 468]],
    speed: 38,
    offset: 95
  }
].map((patrol) => {
  let pathLength = 0;
  const segments = patrol.points.slice(1).map((end, index) => {
    const start = patrol.points[index];
    const length = Math.hypot(end[0] - start[0], end[1] - start[1]);
    pathLength += length;
    return { start, end, length };
  });
  return { ...patrol, segments, pathLength };
});

const LEVEL_TWO_BUTTON = { x: 760, y: 650, width: 220, height: 45 };

function areGearAndDialRestored() {
  return mechanisms[0].activated && mechanisms[1].activated;
}

function canInteractWith(mechanism) {
  return mechanism.type !== "seal" || areGearAndDialRestored();
}

function advanceMechanism(mechanism) {
  mechanism.position = (mechanism.position + 1) % MECHANISM_POSITION_COUNT;
  return mechanism.position === mechanism.target;
}

function getRestorationProgress() {
  const completed = mechanisms.filter((mechanism) => mechanism.activated).length;
  return { completed, remaining: mechanisms.length - completed };
}

function mechanismStatus(mechanism) {
  if (mechanism.activated) return "RESTORED";
  if (mechanism.type === "seal") {
    return canInteractWith(mechanism) ? "READY TO RELEASE" : "RESTORE GEAR + DIAL FIRST";
  }
  return `POSITION ${mechanism.position + 1}/${MECHANISM_POSITION_COUNT} · TARGET ${mechanism.target + 1}`;
}

function formatTime(seconds) {
  const minutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(remainder).padStart(2, "0")}`;
}

function getMovingBlockers(now) {
  if (currentLevel !== 2 || level2Expired || level2Complete) return [];
  const elapsed = (now - level2StartedAt) / 1000;
  return BLOCKER_PATROLS.map((patrol) => {
    const cycleLength = patrol.pathLength * 2;
    const cyclePosition = (elapsed * patrol.speed + patrol.offset) % cycleLength;
    const isReversing = cyclePosition > patrol.pathLength;
    const distance = isReversing ? cycleLength - cyclePosition : cyclePosition;
    let traversed = 0;
    for (const segment of patrol.segments) {
      if (distance <= traversed + segment.length) {
        const segmentProgress = (distance - traversed) / segment.length;
        const x = segment.start[0] + (segment.end[0] - segment.start[0]) * segmentProgress;
        const y = segment.start[1] + (segment.end[1] - segment.start[1]) * segmentProgress;
        const direction = isReversing ? -1 : 1;
        return {
          x,
          y,
          angle: Math.atan2(
            (segment.end[1] - segment.start[1]) * direction,
            (segment.end[0] - segment.start[0]) * direction
          )
        };
      }
      traversed += segment.length;
    }
    return { x: patrol.points[0][0], y: patrol.points[0][1], angle: 0 };
  });
}

function didCirclesCollideDuringStep(playerStart, playerEnd, blockerStart, blockerEnd) {
  const relativeStartX = blockerStart.x - playerStart.x;
  const relativeStartY = blockerStart.y - playerStart.y;
  const relativeDeltaX = (blockerEnd.x - blockerStart.x) - (playerEnd.x - playerStart.x);
  const relativeDeltaY = (blockerEnd.y - blockerStart.y) - (playerEnd.y - playerStart.y);
  const relativeDeltaLengthSquared = relativeDeltaX ** 2 + relativeDeltaY ** 2;
  const closestProgress = relativeDeltaLengthSquared === 0
    ? 0
    : Math.max(0, Math.min(1,
      -(relativeStartX * relativeDeltaX + relativeStartY * relativeDeltaY) / relativeDeltaLengthSquared));
  const closestX = relativeStartX + relativeDeltaX * closestProgress;
  const closestY = relativeStartY + relativeDeltaY * closestProgress;
  return Math.hypot(closestX, closestY) <= PLAYER_BLOCKER_COLLISION_DISTANCE;
}

function roundedRect(x, y, width, height, radius, fill, stroke, lineWidth) {
  context.beginPath();
  context.roundRect(x, y, width, height, radius);
  if (fill) {
    context.fillStyle = fill;
    context.fill();
  }
  if (stroke) {
    context.strokeStyle = stroke;
    context.lineWidth = lineWidth || 1;
    context.stroke();
  }
}

function line(x1, y1, x2, y2, color, width) {
  context.beginPath();
  context.moveTo(x1, y1);
  context.lineTo(x2, y2);
  context.strokeStyle = color;
  context.lineWidth = width || 1;
  context.stroke();
}

function drawPositionMarker(cx, cy, radius, position, color, filled) {
  const angle = -Math.PI / 2 + position * Math.PI / 2;
  const x = cx + Math.cos(angle) * radius;
  const y = cy + Math.sin(angle) * radius;
  context.beginPath();
  if (filled) {
    context.arc(x, y, 5, 0, Math.PI * 2);
    context.fillStyle = color;
    context.fill();
    context.strokeStyle = "#f3e8c9";
    context.lineWidth = 1;
    context.stroke();
  } else {
    context.moveTo(x, y - 5);
    context.lineTo(x + 5, y);
    context.lineTo(x, y + 5);
    context.lineTo(x - 5, y);
    context.closePath();
    context.fillStyle = colors.deep;
    context.fill();
    context.strokeStyle = color;
    context.lineWidth = 2;
    context.stroke();
  }
}

function drawGear(cx, cy, radius, teeth, color, centerColor, rotation, markerColor) {
  context.save();
  context.translate(cx, cy);
  context.rotate(rotation || 0);
  context.beginPath();
  for (let i = 0; i < teeth * 4; i += 1) {
    const angle = (i / (teeth * 4)) * Math.PI * 2;
    const toothRadius = i % 4 < 2 ? radius : radius * 0.84;
    const x = Math.cos(angle) * toothRadius;
    const y = Math.sin(angle) * toothRadius;
    if (i === 0) context.moveTo(x, y);
    else context.lineTo(x, y);
  }
  context.closePath();
  context.fillStyle = color;
  context.fill();
  context.strokeStyle = colors.paleGold;
  context.lineWidth = 2;
  context.stroke();

  context.beginPath();
  context.arc(0, 0, radius * 0.67, 0, Math.PI * 2);
  context.strokeStyle = colors.stone;
  context.lineWidth = 4;
  context.stroke();
  context.beginPath();
  context.arc(0, 0, radius * 0.5, 0, Math.PI * 2);
  context.fillStyle = centerColor || colors.stone;
  context.fill();
  context.strokeStyle = colors.gold;
  context.lineWidth = 2;
  context.stroke();

  for (let i = 0; i < 8; i += 1) {
    const angle = (i / 8) * Math.PI * 2;
    line(
      Math.cos(angle) * radius * 0.18,
      Math.sin(angle) * radius * 0.18,
      Math.cos(angle) * radius * 0.45,
      Math.sin(angle) * radius * 0.45,
      colors.gold,
      3
    );
  }
  context.beginPath();
  if (markerColor) {
    context.arc(0, -radius * 0.67, radius * 0.09, 0, Math.PI * 2);
    context.fillStyle = markerColor;
  } else {
    context.arc(0, 0, radius * 0.13, 0, Math.PI * 2);
    context.fillStyle = "#d8bd7c";
  }
  context.fill();
  context.restore();
}

function drawMechanismNode(mechanism, index) {
  const { x, y, id, label, activated } = mechanism;
  const available = canInteractWith(mechanism);
  const accent = activated ? colors.restored : available ? "#dfb965" : "#92866a";
  const darkAccent = activated ? colors.teal : available ? "#55442a" : "#39372e";

  if (index === selectedMechanism) {
    context.beginPath();
    context.arc(x, y, 25, 0, Math.PI * 2);
    context.strokeStyle = activated ? colors.paleGold : "#f1d58e";
    context.lineWidth = 2;
    context.stroke();
  }

  context.save();
  context.shadowColor = accent;
  context.shadowBlur = activated ? 20 : 12;
  context.beginPath();
  context.arc(x, y, 17, 0, Math.PI * 2);
  context.fillStyle = activated ? colors.restored : "#d8b15f";
  if (!available) context.fillStyle = "#756b51";
  context.fill();
  context.restore();

  context.beginPath();
  context.arc(x, y, 17, 0, Math.PI * 2);
  context.fillStyle = darkAccent;
  context.fill();
  context.strokeStyle = activated ? colors.paleGold : available ? "#f5e4b7" : "#aaa083";
  context.lineWidth = 3;
  context.stroke();
  context.fillStyle = activated ? colors.text : available ? "#f5e4b7" : "#c2b89d";
  context.font = "bold 13px Georgia";
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText(activated ? "✓" : id, x, y + 1);

  roundedRect(x - 88, y + 23, 176, 38, 4, `${colors.panel}ee`, activated ? colors.restoredGlow : colors.gold, 1);
  context.fillStyle = colors.text;
  context.font = "bold 12px Arial";
  context.fillText(label, x, y + 37);
  context.fillStyle = activated ? colors.restoredGlow : available ? "#e0bc70" : colors.muted;
  context.font = "bold 11px Arial";
  context.fillText(mechanismStatus(mechanism), x, y + 53);

  const now = performance.now();
  if (activated && index === restorationFeedbackMechanismIndex && now < restorationFeedbackUntil) {
    const progress = (now - restorationFeedbackStartedAt) / RESTORATION_FEEDBACK_DURATION;
    context.save();
    context.globalAlpha = (1 - progress) * 0.7;
    context.beginPath();
    context.arc(x, y, 23 + progress * 11, 0, Math.PI * 2);
    context.strokeStyle = colors.restoredGlow;
    context.lineWidth = 2;
    context.stroke();
    context.restore();
  }
}

function drawBlockedPassage(x, y, width, height, label, unlocked) {
  roundedRect(x, y, width, height, 5, "#171b18", "#776848", 2);
  const centerX = x + width / 2;
  if (unlocked) {
    const opening = context.createLinearGradient(centerX, y, centerX, y + height);
    opening.addColorStop(0, "#9bb18b");
    opening.addColorStop(0.35, "#4e7968");
    opening.addColorStop(1, "#202b25");
    context.beginPath();
    context.moveTo(x + 20, y + height - 8);
    context.lineTo(x + 20, y + 43);
    context.arc(centerX, y + 43, 41, Math.PI, 0);
    context.lineTo(x + width - 20, y + height - 8);
    context.closePath();
    context.fillStyle = opening;
    context.fill();
    context.strokeStyle = "#8cc59c";
    context.lineWidth = 2;
    context.stroke();

    context.save();
    context.shadowColor = "#8cc59c";
    context.shadowBlur = 16;
    line(centerX - 30, y + height - 9, centerX, y + 48, "#a6d9ac", 2);
    line(centerX + 30, y + height - 9, centerX, y + 48, "#a6d9ac", 2);
    context.restore();
    line(x + 16, y + height - 8, x + width - 16, y + height - 8, "#d4bd7d", 3);
    roundedRect(centerX - 42, y + height - 28, 84, 22, 4, "#1c2a22ee", "#79b38a", 1);
    context.fillStyle = "#b8e4ba";
    context.font = "bold 10px Arial";
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText("OPEN PATH", centerX, y + height - 17);
    return;
  }

  context.fillStyle = "#292a23";
  context.fillRect(x + 7, y + 7, width - 14, height - 14);
  context.save();
  context.beginPath();
  context.rect(x + 7, y + 7, width - 14, height - 14);
  context.clip();
  for (let i = -height; i < width; i += 34) {
    line(x + i, y + height - 9, x + i + height, y + 9, "#625a45", 8);
    line(x + i + 5, y + height - 9, x + i + height + 5, y + 9, "#393a30", 3);
  }
  context.restore();
  const lockY = y + 34;
  context.beginPath();
  context.arc(centerX, lockY, 8, Math.PI, 0);
  context.lineTo(centerX + 8, lockY + 5);
  context.moveTo(centerX - 8, lockY);
  context.lineTo(centerX - 8, lockY + 5);
  context.strokeStyle = "#d0ad67";
  context.lineWidth = 3;
  context.stroke();
  roundedRect(centerX - 11, lockY + 3, 22, 17, 3, "#a78349", "#e0c27e", 1);
  context.beginPath();
  context.arc(centerX, lockY + 9, 2, 0, Math.PI * 2);
  context.fillStyle = "#30291b";
  context.fill();
  context.fillRect(centerX - 1, lockY + 10, 2, 4);
  roundedRect(x + width / 2 - 48, y + height - 28, 96, 22, 4, "#211f19", "#9d7943", 1);
  context.fillStyle = "#e0c27e";
  context.font = "bold 10px Arial";
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText(label, centerX, y + height - 17);
}

function drawRestoredRoute(points) {
  context.save();
  context.shadowColor = colors.restoredGlow;
  context.shadowBlur = 12;
  context.beginPath();
  context.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i += 1) {
    context.lineTo(points[i][0], points[i][1]);
  }
  context.strokeStyle = colors.restoredGlow;
  context.lineWidth = 3;
  context.stroke();
  context.restore();
}

function drawBlockerTrack() {
  if (currentLevel !== 2 || level2Expired || level2Complete) return;
  context.save();
  for (const patrol of BLOCKER_PATROLS) {
    context.beginPath();
    context.moveTo(patrol.points[0][0], patrol.points[0][1]);
    for (let i = 1; i < patrol.points.length; i += 1) {
      context.lineTo(patrol.points[i][0], patrol.points[i][1]);
    }
    context.setLineDash([6, 9]);
    context.strokeStyle = `${colors.hazardGlow}88`;
    context.lineWidth = 3;
    context.stroke();
  }
  context.restore();
}

function drawMovingBlockers() {
  const blockers = getMovingBlockers(performance.now());
  for (const blocker of blockers) {
    context.save();
    context.translate(blocker.x, blocker.y);
    context.rotate(blocker.angle);
    context.shadowColor = colors.hazardGlow;
    context.shadowBlur = 15;
    context.beginPath();
    for (let point = 0; point < 12; point += 1) {
      const angle = (point / 12) * Math.PI * 2;
      const radius = point % 2 === 0 ? BLOCKER_RADIUS : BLOCKER_RADIUS * 0.73;
      const x = Math.cos(angle) * radius;
      const y = Math.sin(angle) * radius;
      if (point === 0) context.moveTo(x, y);
      else context.lineTo(x, y);
    }
    context.closePath();
    context.fillStyle = colors.hazard;
    context.fill();
    context.strokeStyle = colors.hazardEdge;
    context.lineWidth = 2;
    context.stroke();
    context.beginPath();
    context.arc(0, 0, 5, 0, Math.PI * 2);
    context.fillStyle = colors.paleGold;
    context.fill();
    context.restore();
  }
}

function drawPlayer() {
  if (currentLevel !== 2) return;
  const collided = performance.now() < collisionFeedbackUntil;
  context.save();
  context.translate(player.x, player.y);
  context.rotate(player.facing);
  context.beginPath();
  context.ellipse(0, 9, 12, 5, 0, 0, Math.PI * 2);
  context.fillStyle = "#090d0b99";
  context.fill();
  if (collided) {
    context.beginPath();
    context.arc(0, 0, 21, 0, Math.PI * 2);
    context.fillStyle = `${colors.hazardGlow}44`;
    context.fill();
    context.strokeStyle = colors.hazardEdge;
    context.lineWidth = 2;
    context.stroke();

    const pulseProgress = Math.min(
      (performance.now() - collisionFeedbackStartedAt) / COLLISION_PULSE_DURATION,
      1
    );
    context.beginPath();
    context.arc(0, 0, 23 + pulseProgress * 9, 0, Math.PI * 2);
    context.globalAlpha = (1 - pulseProgress) * 0.8;
    context.strokeStyle = colors.hazardEdge;
    context.lineWidth = 2;
    context.stroke();
    context.globalAlpha = 1;
  }
  roundedRect(-7, -3, 14, 15, 4, colors.teal, colors.paleGold, 2);
  context.beginPath();
  context.arc(0, -7, 5, 0, Math.PI * 2);
  context.fillStyle = "#d8b27a";
  context.fill();
  context.strokeStyle = "#f0d7a1";
  context.lineWidth = 1;
  context.stroke();
  line(0, -10, 0, -17, "#e5c779", 2);
  context.beginPath();
  context.arc(0, -18, 2, 0, Math.PI * 2);
  context.fillStyle = "#f2df9e";
  context.fill();
  context.restore();
}

function drawCollisionAlert() {
  if (performance.now() >= collisionFeedbackUntil || level2Expired || level2Complete) return;
  const recoverySeconds = Math.max(0, (collisionFeedbackUntil - performance.now()) / 1000);
  roundedRect(460, 101, 360, 30, 5, colors.hazardPanel, colors.hazardEdge, 2);
  context.fillStyle = "#ffe1bf";
  context.font = "bold 11px Arial";
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText(`WARDEN IMPACT · SPAWN RESET · ${recoverySeconds.toFixed(1)}s RECOVERY`, 640, 116);
  context.textAlign = "left";
}

function drawLevelFeedback() {
  const trainingComplete = currentLevel === 1 && mechanisms.every((mechanism) => mechanism.activated);
  const message = level2Expired
    ? "TIME EXPIRED · RETRY LEVEL 2"
    : level2Complete
      ? "LEVEL 2 COMPLETE · EXIT OPEN"
      : trainingComplete
        ? "TRAINING COMPLETE · CONTINUE WHEN READY"
        : "";
  if (!message) return;

  const isTimedOut = level2Expired;
  roundedRect(
    460,
    101,
    360,
    30,
    5,
    isTimedOut ? colors.hazardPanel : `${colors.teal}ee`,
    isTimedOut ? colors.hazardEdge : colors.restoredGlow,
    2
  );
  context.fillStyle = colors.text;
  context.font = "bold 11px Arial";
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText(message, 640, 116);
  context.textAlign = "left";
}

function drawHeader() {
  const { completed, remaining } = getRestorationProgress();
  const progress = (completed / mechanisms.length) * 100;
  const stageTitle = currentLevel === 1 ? "LEVEL 01 · TRAINING CHAMBER" : "LEVEL 02 · TEMPLE GAUNTLET";
  const timeLabel = currentLevel === 1 ? "TIME LIMIT" : "TIME LEFT";
  const timeValue = currentLevel === 1
    ? "NONE"
    : level2Complete
      ? "CLEAR"
      : formatTime(timeRemaining);
  context.fillStyle = colors.panel;
  context.fillRect(0, 0, W, 91);
  line(0, 90, W, 90, "#947b4e", 2);
  context.fillStyle = colors.gold;
  context.font = "bold 13px Arial";
  context.textAlign = "left";
  context.textBaseline = "alphabetic";
  context.fillText(stageTitle, 38, 31);
  context.fillStyle = colors.text;
  context.font = "bold 26px Georgia";
  context.fillText("ANCIENT MECHANISM", 36, 64);

  line(356, 22, 356, 69, "#554d3c", 1);
  drawStat(390, "LEVEL", String(currentLevel).padStart(2, "0"), 92);
  drawStat(538, "SCORE", String(completed * 100).padStart(4, "0"), 118);
  drawStat(714, timeLabel, timeValue, 106);

  context.fillStyle = colors.muted;
  context.font = "bold 12px Arial";
  context.fillText("RESTORATION STATUS", 900, 31);
  roundedRect(900, 42, 320, 15, 7, "#35382e", "#6f6349", 1);
  if (progress > 0) {
    roundedRect(902, 44, 316 * progress / 100, 11, 5, "#83bd91");
  }
  context.fillStyle = colors.paleGold;
  context.font = "bold 12px Arial";
  context.textAlign = "right";
  context.fillText(`${Math.round(progress)}%`, 1220, 72);
  context.textAlign = "left";
  context.fillStyle = colors.muted;
  context.font = "12px Arial";
  context.fillText(`${completed} COMPLETED  ·  ${remaining} REMAINING`, 900, 72);
}

function drawStat(x, label, value, valueOffset) {
  context.fillStyle = colors.muted;
  context.font = "bold 12px Arial";
  context.textAlign = "left";
  context.fillText(label, x, 32);
  context.fillStyle = colors.paleGold;
  context.font = "bold 24px Georgia";
  context.fillText(value, x, 63);
  if (valueOffset) line(x + valueOffset, 23, x + valueOffset, 68, "#554d3c", 1);
}

function drawRoom() {
  const wall = context.createLinearGradient(0, 92, 0, 630);
  wall.addColorStop(0, colors.deep);
  wall.addColorStop(0.55, colors.stone);
  wall.addColorStop(1, colors.ink);
  context.fillStyle = wall;
  context.fillRect(0, 92, W, 538);

  for (let row = 0; row < 7; row += 1) {
    const y = 116 + row * 49;
    const offset = row % 2 ? 0 : 44;
    for (let x = -70 + offset; x < W; x += 148) {
      roundedRect(x, y, 138, 39, 3, row % 2 ? "#ffffff05" : "#00000008", "#c8b98c12", 1);
    }
  }

  const vignette = context.createRadialGradient(640, 345, 90, 640, 345, 600);
  vignette.addColorStop(0, "#c1a16516");
  vignette.addColorStop(1, "#080c0a99");
  context.fillStyle = vignette;
  context.fillRect(0, 92, W, 538);

  roundedRect(192, 119, 896, 447, 11, colors.deep, colors.gold, 3);
  roundedRect(205, 132, 870, 421, 7, null, colors.stoneLight, 2);
  context.fillStyle = colors.stone;
  context.beginPath();
  context.moveTo(238, 535);
  context.lineTo(1042, 535);
  context.lineTo(855, 330);
  context.lineTo(425, 330);
  context.closePath();
  context.fill();
  context.strokeStyle = colors.gold;
  context.lineWidth = 3;
  context.stroke();

  for (let i = 0; i < 7; i += 1) {
    const y = 363 + i * i * 4.1;
    line(310 - i * 9, y, 970 + i * 9, y, "#c2a66c22", 2);
  }
  for (let i = 0; i < 8; i += 1) {
    const x = 340 + i * 86;
    line(640, 333, x, 551, "#d0b77a18", 1);
  }

  drawTempleReliefs();
  drawMechanicalPathways();
  drawBlockerTrack();
  drawPillar(244, 145);
  drawPillar(1018, 145);
  drawArch();
  drawBlockedPassage(283, 277, 122, 102, "LOCKED", mechanisms[0].activated);
  drawBlockedPassage(875, 277, 122, 102, "LOCKED", mechanisms[1].activated);
  if (mechanisms[0].activated) {
    drawRestoredRoute([[405, 350], [438, 350], [462, 362], [484, 373]]);
  }
  if (mechanisms[1].activated) {
    drawRestoredRoute([[875, 350], [842, 350], [818, 362], [796, 373]]);
  }
  drawMechanism();
  drawRoomDetails();
  mechanisms.forEach(drawMechanismNode);
  drawMovingBlockers();
  drawPlayer();
  drawCollisionAlert();
  drawLevelFeedback();
}

function drawPillar(x, y) {
  context.fillStyle = colors.stoneLight;
  context.fillRect(x, y, 34, 382);
  context.fillStyle = colors.gold;
  context.fillRect(x - 7, y, 48, 15);
  context.fillRect(x - 7, y + 367, 48, 15);
  context.fillStyle = colors.deep;
  context.fillRect(x + 7, y + 20, 5, 345);
  context.fillRect(x + 21, y + 20, 4, 345);
  line(x - 4, y + 21, x + 37, y + 21, "#c6aa6a88", 2);
  line(x - 4, y + 360, x + 37, y + 360, "#c6aa6a88", 2);
  for (let mark = 0; mark < 5; mark += 1) {
    line(x + 6, y + 70 + mark * 55, x + 28, y + 70 + mark * 55, "#c6aa6a66", 2);
  }
  for (let mark = 0; mark < 2; mark += 1) {
    const cy = y + 112 + mark * 140;
    context.beginPath();
    context.arc(x + 17, cy, 7, 0, Math.PI * 2);
    context.strokeStyle = "#c6aa6a88";
    context.lineWidth = 1;
    context.stroke();
    line(x + 12, cy, x + 22, cy, "#c6aa6a88", 1);
    line(x + 17, cy - 5, x + 17, cy + 5, "#c6aa6a88", 1);
  }
}

function drawTempleReliefs() {
  for (const x of [82, 1128]) {
    roundedRect(x, 227, 70, 190, 4, "#252a24", "#655b43", 2);
    roundedRect(x + 7, 235, 56, 174, 3, "#30342b", "#494536", 1);
    line(x + 14, 249, x + 56, 249, "#8c774d", 2);
    line(x + 14, 395, x + 56, 395, "#8c774d", 2);
    for (let mark = 0; mark < 3; mark += 1) {
      const cy = 280 + mark * 42;
      context.beginPath();
      context.arc(x + 35, cy, 10, 0, Math.PI * 2);
      context.strokeStyle = "#aa8f57";
      context.lineWidth = 1;
      context.stroke();
      context.beginPath();
      context.moveTo(x + 35, cy - 7);
      context.lineTo(x + 39, cy);
      context.lineTo(x + 35, cy + 7);
      context.lineTo(x + 31, cy);
      context.closePath();
      context.stroke();
      context.beginPath();
      context.arc(x + 35, cy, 2, 0, Math.PI * 2);
      context.fillStyle = "#c5a35f";
      context.fill();
    }
  }
}

function drawMechanicalPathways() {
  const tracks = [
    [[405, 350], [438, 350], [462, 362], [484, 373]],
    [[875, 350], [842, 350], [818, 362], [796, 373]],
    [[505, 468], [548, 484], [590, 496], [628, 501]],
    [[775, 468], [732, 484], [690, 496], [652, 501]]
  ];

  for (const points of tracks) {
    context.beginPath();
    context.moveTo(points[0][0], points[0][1]);
    for (let i = 1; i < points.length; i += 1) {
      context.lineTo(points[i][0], points[i][1]);
    }
    context.strokeStyle = colors.deep;
    context.lineWidth = 12;
    context.stroke();
    context.strokeStyle = colors.gold;
    context.lineWidth = 2;
    context.stroke();
    for (let i = 0; i < points.length - 1; i += 1) {
      const [x1, y1] = points[i];
      const [x2, y2] = points[i + 1];
      const length = Math.hypot(x2 - x1, y2 - y1);
      const nx = ((y2 - y1) / length) * 5;
      const ny = (-(x2 - x1) / length) * 5;
      for (let step = 9; step < length - 4; step += 18) {
        const ratio = step / length;
        const cx = x1 + (x2 - x1) * ratio;
        const cy = y1 + (y2 - y1) * ratio;
        line(cx - nx, cy - ny, cx + nx, cy + ny, "#d0b77a99", 2);
      }
    }
  }
}

function drawArch() {
  context.beginPath();
  context.moveTo(450, 351);
  context.lineTo(450, 337);
  context.arc(640, 337, 190, Math.PI, 0);
  context.lineTo(830, 351);
  context.strokeStyle = colors.stoneLight;
  context.lineWidth = 12;
  context.stroke();
  context.beginPath();
  context.moveTo(466, 348);
  context.lineTo(466, 337);
  context.arc(640, 337, 174, Math.PI, 0);
  context.lineTo(814, 348);
  context.strokeStyle = "#c5a35f55";
  context.lineWidth = 2;
  context.stroke();

  for (let i = 0; i < 11; i += 1) {
    const angle = Math.PI + (i / 10) * Math.PI;
    const x = 640 + Math.cos(angle) * 188;
    const y = 337 + Math.sin(angle) * 188;
    context.save();
    context.translate(x, y);
    context.rotate(angle + Math.PI / 2);
    roundedRect(-13, -7, 26, 14, 2, "#645a42", "#ad9360", 1);
    context.restore();
  }
}

function drawMechanism() {
  const glow = context.createRadialGradient(640, 354, 10, 640, 354, 205);
  glow.addColorStop(0, "#e5b75c39");
  glow.addColorStop(1, "#e5b75c00");
  context.fillStyle = glow;
  context.fillRect(435, 149, 410, 410);

  context.beginPath();
  context.arc(640, 354, 155, 0, Math.PI * 2);
  context.fillStyle = colors.deep;
  context.fill();
  context.strokeStyle = colors.gold;
  context.lineWidth = 5;
  context.stroke();
  context.beginPath();
  context.arc(640, 354, 141, 0, Math.PI * 2);
  context.strokeStyle = colors.stoneLight;
  context.lineWidth = 2;
  context.stroke();

  for (let i = 0; i < 24; i += 1) {
    const angle = (i / 24) * Math.PI * 2;
    const x = 640 + Math.cos(angle) * 148;
    const y = 354 + Math.sin(angle) * 148;
    context.beginPath();
    context.arc(x, y, 3, 0, Math.PI * 2);
    context.fillStyle = i % 2 ? colors.paleGold : colors.stoneLight;
    context.fill();
  }

  drawGear(640, 354, 101, 16, colors.stoneLight, colors.deep);
  drawGear(
    571,
    294,
    47,
    12,
    colors.stoneLight,
    colors.deep,
    mechanisms[0].position * Math.PI / 2,
    mechanisms[0].activated ? colors.restored : "#dfb965"
  );
  drawGear(709, 294, 47, 12, colors.stoneLight, colors.deep);
  drawGear(571, 414, 47, 12, colors.stoneLight, colors.deep);
  drawGear(709, 414, 47, 12, colors.stoneLight, colors.deep);
  drawPositionMarker(571, 294, 43, mechanisms[0].target, "#f1d58e", false);

  context.beginPath();
  context.arc(640, 354, 54, 0, Math.PI * 2);
  context.fillStyle = "#20251f";
  context.fill();
  context.strokeStyle = "#d1b16d";
  context.lineWidth = 3;
  context.stroke();
  context.fillStyle = "#e2cf9a";
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.font = "bold 12px Georgia";
  context.fillText("SOL", 640, 351);
  context.fillStyle = "#9c8b62";
  context.font = "10px Georgia";
  context.fillText("XII", 640, 370);
  line(640, 314, 640, 332, "#e5c474", 2);
  line(604, 354, 622, 354, "#e5c474", 2);
  line(658, 354, 676, 354, "#e5c474", 2);
  line(640, 376, 640, 394, "#e5c474", 2);
  drawPositionMarker(640, 354, 44, mechanisms[1].target, "#f1d58e", false);
  drawPositionMarker(
    640,
    354,
    33,
    mechanisms[1].position,
    mechanisms[1].activated ? colors.restored : "#dfb965",
    true
  );
}

function drawRoomDetails() {
  context.fillStyle = "#c4a66a";
  context.font = "bold 10px Arial";
  context.textAlign = "center";
  context.textBaseline = "alphabetic";
  context.fillText("WEST PASSAGE", 344, 397);
  context.fillText("EAST PASSAGE", 936, 397);

  const exitOpen = mechanisms[2].activated;
  if (exitOpen) {
    context.beginPath();
    context.arc(640, 585, 24, Math.PI, Math.PI * 2);
    context.closePath();
    context.fillStyle = "#315342";
    context.fill();
    context.strokeStyle = colors.restoredGlow;
    context.lineWidth = 2;
    context.stroke();
    context.save();
    context.shadowColor = colors.restoredGlow;
    context.shadowBlur = 14;
    line(624, 585, 640, 565, "#c0e0a9", 2);
    line(656, 585, 640, 565, "#c0e0a9", 2);
    context.restore();
    context.fillStyle = "#a9dfb1";
    context.font = "bold 9px Arial";
    context.textBaseline = "alphabetic";
    context.fillText("EXIT OPEN", 640, 619);
  } else {
    context.strokeStyle = "#b89758";
    context.lineWidth = 2;
    context.beginPath();
    context.arc(640, 585, 23, Math.PI, Math.PI * 2);
    context.stroke();
    context.beginPath();
    context.arc(640, 585, 15, Math.PI, Math.PI * 2);
    context.strokeStyle = "#786746";
    context.stroke();
    for (let i = 0; i < 7; i += 1) {
      line(624 + i * 5, 584, 624 + i * 5, 590, "#c4a66a", 1);
    }
    context.fillStyle = "#a99c7e";
    context.font = "bold 9px Arial";
    context.textBaseline = "alphabetic";
    context.fillText("FINAL SEAL", 640, 619);
  }
}

function drawFooter() {
  const { completed, remaining } = getRestorationProgress();
  const trainingHint = getTrainingHint();
  context.fillStyle = colors.panel;
  context.fillRect(0, 631, W, 89);
  line(0, 631, W, 631, "#947b4e", 2);

  roundedRect(35, 649, 36, 36, 5, "#37352a", "#9b8150", 1);
  context.fillStyle = colors.paleGold;
  context.font = "bold 17px Georgia";
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText("?", 53, 668);
  context.textAlign = "left";
  context.fillStyle = colors.muted;
  context.font = "bold 12px Arial";
  context.fillText("CURRENT OBJECTIVE", 88, 660);
  context.fillStyle = colors.text;
  context.font = "14px Georgia";
  context.fillText(`Restore gear, dial, seal: ${completed} complete · ${remaining} remaining.`, 88, 681);

  line(535, 650, 535, 710, "#554d3c", 1);
  const showContinue = currentLevel === 1 && completed === mechanisms.length;
  const showRetry = currentLevel === 2 && level2Expired;
  context.fillStyle = colors.gold;
  context.font = "bold 12px Arial";
  if (showContinue) {
    context.fillText("TRAINING COMPLETE", 562, 660);
    drawFooterAction("CONTINUE TO LEVEL 2", "ENTER TO BEGIN · 60 SECONDS");
  } else if (showRetry) {
    context.fillText("TIME EXPIRED", 562, 660);
    drawFooterAction("RETRY LEVEL 2", "R TO RESTART · 60 SECONDS");
  } else if (level2Complete) {
    context.fillText("LEVEL 2 COMPLETE", 562, 660);
    context.fillStyle = colors.text;
    context.font = "11px Arial";
    context.fillText("All mechanisms restored; all pathways open.", 562, 680);
  } else {
    context.fillText(currentLevel === 1 ? "TRAINING GUIDE" : "LEVEL 2 · MOVING WARDENS", 562, 660);
    context.fillStyle = colors.text;
    context.font = "12px Arial";
    context.fillText(trainingHint, 562, 680);
    context.fillStyle = colors.muted;
    context.font = "10px Arial";
    context.fillText(
      currentLevel === 1
        ? "Arrows select · Enter/Space interact · no timer"
        : "WASD move · Arrows select · Enter/Space · 1-3 direct",
      562,
      698
    );
  }

  roundedRect(1010, 652, 232, 39, 5, "#242a23", "#716141", 1);
  context.fillStyle = colors.paleGold;
  context.font = "bold 11px Arial";
  context.textAlign = "center";
  context.fillText("ANCIENT MECHANISM", 1126, 669);
  context.fillStyle = colors.muted;
  context.font = "10px Arial";
  context.fillText("CHAMBER 01  ·  THE SUNKEN CLOCKWORK", 1126, 682);
}

function drawFooterAction(label, instruction) {
  const { x, y, width, height } = LEVEL_TWO_BUTTON;
  roundedRect(x, y, width, height, 5, "#27372d", "#9acb98", 2);
  context.fillStyle = "#e7ebcf";
  context.font = "bold 11px Arial";
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText(label, x + width / 2, y + 15);
  context.fillStyle = "#a9c39d";
  context.font = "9px Arial";
  context.fillText(instruction, x + width / 2, y + 32);
  context.textAlign = "left";
}

function getTrainingHint() {
  if (currentLevel === 1) {
    if (mechanisms.every((mechanism) => mechanism.activated)) {
      return "Training complete. Continue when you're ready; there is no timer.";
    }
    if (!mechanisms[0].activated) return "NEXT: Turn Gear — press 1 or click node I to align target 3.";
    if (!mechanisms[1].activated) return "NEXT: Set Dial — press 2 or click node II to align target 3.";
    return "NEXT: Release Seal — press 3 or click node III to open the exit.";
  }
  if (level2Expired) return "Time expired. Press R or use Retry Level 2 to try again.";
  if (level2Complete) return "Level 2 complete. All pathways are open.";
  const lockoutRemaining = blockerLockoutUntil - performance.now();
  if (lockoutRemaining > 0) {
    return `BLOCKER HIT · Wait ${(lockoutRemaining / 1000).toFixed(1)}s; restored progress is safe.`;
  }
  const nextMechanism = mechanisms.find((mechanism) => !mechanism.activated && canInteractWith(mechanism));
  if (nextMechanism) {
    return `WASD move. Avoid wardens; use ${nextMechanism.id} ${nextMechanism.label} when clear.`;
  }
  return "Avoid moving wardens and keep the pathways clear.";
}

function announce(message) {
  document.getElementById("gameStatus").textContent = message;
}

function updateAccessibleLabel() {
  const { completed, remaining } = getRestorationProgress();
  const details = mechanisms
    .map((mechanism) => `${mechanism.label}: ${mechanismStatus(mechanism).toLowerCase()}`)
    .join(". ");
  const selected = mechanisms[selectedMechanism];
  const paths = `West Passage ${mechanisms[0].activated ? "open" : "locked"}. East Passage ${mechanisms[1].activated ? "open" : "locked"}. Final exit ${mechanisms[2].activated ? "open" : "sealed"}.`;
  const trainingHint = getTrainingHint();
  const stageDescription = currentLevel === 1
    ? "Level 1 training stage with no timer."
    : level2Complete
      ? "Level 2 complete. The timer is stopped and all pathways are open."
      : level2Expired
        ? "Level 2 timed out. 00:00 remaining."
        : `Level 2 timed stage. ${formatTime(timeRemaining)} remaining. WASD moves the explorer along the chamber floor. Moving blockers patrol marked routes; player collision returns the explorer to spawn and pauses interactions for 1.4 seconds without losing restored progress.`;
  const lockout = performance.now() < blockerLockoutUntil
    ? ` Interactions locked for ${((blockerLockoutUntil - performance.now()) / 1000).toFixed(1)} seconds.`
    : "";
  const label = `Ancient Mechanism. ${stageDescription} Restoration progress: ${completed} of ${mechanisms.length} complete, ${remaining} remaining. Mechanism status: ${details}. Selected: ${selected.label}, ${mechanismStatus(selected).toLowerCase()}. ${paths} Training hint: ${trainingHint}${lockout} Controls: use arrow keys to select a mechanism. Press Enter or Space to interact, or press 1, 2, or 3 to interact directly.`;
  if (canvas.getAttribute("aria-label") !== label) {
    canvas.setAttribute("aria-label", label);
  }
}

function render() {
  context.lineJoin = "round";
  context.lineCap = "round";
  context.fillStyle = colors.ink;
  context.fillRect(0, 0, W, H);
  drawRoom();
  drawHeader();
  drawFooter();
  updateAccessibleLabel();
}

function clearFeedbackAnimation() {
  if (feedbackAnimationFrameId !== null) {
    cancelAnimationFrame(feedbackAnimationFrameId);
    feedbackAnimationFrameId = null;
  }
  feedbackAnimationUntil = 0;
  restorationFeedbackMechanismIndex = -1;
  restorationFeedbackStartedAt = 0;
  restorationFeedbackUntil = 0;
}

function scheduleFeedbackAnimation(until) {
  feedbackAnimationUntil = Math.max(feedbackAnimationUntil, until);
  if (feedbackAnimationFrameId !== null || (currentLevel === 2 && animationFrameId !== null)) return;

  const renderFeedbackFrame = (now) => {
    render();
    if (now < feedbackAnimationUntil) {
      feedbackAnimationFrameId = requestAnimationFrame(renderFeedbackFrame);
    } else {
      feedbackAnimationFrameId = null;
      restorationFeedbackMechanismIndex = -1;
    }
  };
  feedbackAnimationFrameId = requestAnimationFrame(renderFeedbackFrame);
}

function resetMechanisms() {
  clearFeedbackAnimation();
  for (const mechanism of mechanisms) {
    mechanism.activated = false;
    if (typeof mechanism.position === "number") mechanism.position = 0;
  }
  selectedMechanism = 0;
  blockerLockoutUntil = 0;
  collisionFeedbackUntil = 0;
  collisionFeedbackStartedAt = 0;
  resetPlayerToSpawn();
}

function resetPlayerToSpawn() {
  movementKeys.clear();
  player.x = PLAYER_SPAWN.x;
  player.y = PLAYER_SPAWN.y;
  player.facing = -Math.PI / 2;
}

function isWalkablePosition(x, y) {
  const top = 330;
  const bottom = 535;
  if (y < top + PLAYER_RADIUS || y > bottom - PLAYER_RADIUS) return false;
  const depth = (y - top) / (bottom - top);
  const leftEdge = 425 + (238 - 425) * depth + PLAYER_RADIUS;
  const rightEdge = 855 + (1042 - 855) * depth - PLAYER_RADIUS;
  if (x < leftEdge || x > rightEdge) return false;
  return Math.hypot(x - 640, y - 354) >= 166;
}

function movePlayer(now, deltaSeconds) {
  if (now < blockerLockoutUntil) return;
  let dx = 0;
  let dy = 0;
  if (movementKeys.has("a")) dx -= 1;
  if (movementKeys.has("d")) dx += 1;
  if (movementKeys.has("w")) dy -= 1;
  if (movementKeys.has("s")) dy += 1;
  if (dx !== 0 || dy !== 0) {
    const length = Math.hypot(dx, dy);
    dx /= length;
    dy /= length;
    player.facing = Math.atan2(dy, dx);
  }

  const stepCount = Math.max(1, Math.ceil(deltaSeconds / MOVEMENT_STEP_SECONDS));
  const stepSeconds = deltaSeconds / stepCount;
  const frameStart = now - deltaSeconds;
  let previousPlayerPosition = { x: player.x, y: player.y };
  let previousBlockers = getMovingBlockers(frameStart);
  for (let step = 1; step <= stepCount; step += 1) {
    if (dx !== 0 || dy !== 0) {
      const distance = PLAYER_MOVEMENT_SPEED * stepSeconds;
      const nextX = player.x + dx * distance;
      if (isWalkablePosition(nextX, player.y)) player.x = nextX;
      const nextY = player.y + dy * distance;
      if (isWalkablePosition(player.x, nextY)) player.y = nextY;
    }

    const stepTime = frameStart + step * stepSeconds;
    const currentBlockers = getMovingBlockers(stepTime);
    const currentPlayerPosition = { x: player.x, y: player.y };
    const collided = currentBlockers.some((blocker, index) =>
      didCirclesCollideDuringStep(
        previousPlayerPosition,
        currentPlayerPosition,
        previousBlockers[index],
        blocker
      )
    );
    if (collided) {
      resetPlayerToSpawn();
      blockerLockoutUntil = now + BLOCKER_LOCKOUT_DURATION;
      collisionFeedbackUntil = blockerLockoutUntil;
      collisionFeedbackStartedAt = now;
      announce("Collision! A moving blocker hit the explorer. Returned to spawn; interactions paused for 1.4 seconds. Restored progress is safe.");
      return;
    }
    previousPlayerPosition = currentPlayerPosition;
    previousBlockers = currentBlockers;
  }
}

function expireLevelTwo() {
  timeRemaining = 0;
  level2Expired = true;
  blockerLockoutUntil = 0;
  movementKeys.clear();
  if (animationFrameId !== null) {
    cancelAnimationFrame(animationFrameId);
    animationFrameId = null;
  }
  render();
  announce("Time expired. Press R or use Retry Level 2 to try again.");
}

function updateLevelTwoFrame(now) {
  animationFrameId = null;
  if (currentLevel !== 2 || level2Complete || level2Expired) return;
  const elapsed = now - level2StartedAt;
  timeRemaining = Math.max(0, Math.ceil((LEVEL_TWO_DURATION * 1000 - elapsed) / 1000));
  if (elapsed >= LEVEL_TWO_DURATION * 1000) {
    expireLevelTwo();
    return;
  }
  const deltaSeconds = Math.min(Math.max((now - lastFrameAt) / 1000, 0), MAX_FRAME_DELTA_SECONDS);
  lastFrameAt = now;
  movePlayer(now, deltaSeconds);
  render();
  animationFrameId = requestAnimationFrame(updateLevelTwoFrame);
}

function startLevelTwo() {
  if (currentLevel !== 1 || getRestorationProgress().remaining > 0) return;
  if (animationFrameId !== null) cancelAnimationFrame(animationFrameId);
  resetMechanisms();
  currentLevel = 2;
  timeRemaining = LEVEL_TWO_DURATION;
  level2StartedAt = performance.now();
  lastFrameAt = level2StartedAt;
  level2Expired = false;
  level2Complete = false;
  render();
  announce("Level 2 started. Restore the mechanisms within 60 seconds and avoid the moving wardens.");
  animationFrameId = requestAnimationFrame(updateLevelTwoFrame);
}

function retryLevelTwo() {
  if (currentLevel !== 2 || !level2Expired) return;
  resetMechanisms();
  timeRemaining = LEVEL_TWO_DURATION;
  level2StartedAt = performance.now();
  lastFrameAt = level2StartedAt;
  level2Expired = false;
  level2Complete = false;
  render();
  announce("Level 2 restarted. You have 60 seconds.");
  animationFrameId = requestAnimationFrame(updateLevelTwoFrame);
}

function isWithinLevelButton(point) {
  const button = LEVEL_TWO_BUTTON;
  return point.x >= button.x
    && point.x <= button.x + button.width
    && point.y >= button.y
    && point.y <= button.y + button.height;
}

function canvasPointFromPointer(event) {
  const bounds = canvas.getBoundingClientRect();
  return {
    x: ((event.clientX - bounds.left) / bounds.width) * W,
    y: ((event.clientY - bounds.top) / bounds.height) * H
  };
}

function interactWithMechanism(index) {
  const mechanism = mechanisms[index];
  selectedMechanism = index;
  if (currentLevel === 2
    && !level2Complete
    && performance.now() - level2StartedAt >= LEVEL_TWO_DURATION * 1000) {
    expireLevelTwo();
    return;
  }
  if (level2Expired) {
    announce("Time expired. Press R or use Retry Level 2 to try again.");
    return;
  }
  if (level2Complete) {
    announce("Level 2 is complete. All pathways are open.");
    return;
  }
  if (mechanism.activated) {
    announce(`${mechanism.label} is already restored.`);
    return;
  }
  if (!canInteractWith(mechanism)) {
    render();
    announce("Release Seal is locked. Align the Turn Gear and Set Dial first.");
    return;
  }
  const now = performance.now();
  if (currentLevel === 2 && now < blockerLockoutUntil) {
    const wait = ((blockerLockoutUntil - now) / 1000).toFixed(1);
    announce(`Warden impact. Interactions return in ${wait} seconds; restored progress is safe.`);
    return;
  }

  if (mechanism.type === "seal") {
    mechanism.activated = true;
    selectedMechanism = index;
    level2Complete = currentLevel === 2;
    restorationFeedbackMechanismIndex = index;
    restorationFeedbackStartedAt = performance.now();
    restorationFeedbackUntil = restorationFeedbackStartedAt + RESTORATION_FEEDBACK_DURATION;
    if (level2Complete && animationFrameId !== null) {
      cancelAnimationFrame(animationFrameId);
      animationFrameId = null;
    }
    render();
    scheduleFeedbackAnimation(restorationFeedbackUntil);
    const { completed, remaining } = getRestorationProgress();
    announce(
      currentLevel === 2
        ? `Level 2 complete. The final exit is open. ${completed} complete, ${remaining} remaining.`
        : "Training complete. Click Continue to Level 2 or press Enter when ready."
    );
    return;
  }

  if (advanceMechanism(mechanism)) {
    mechanism.activated = true;
    restorationFeedbackMechanismIndex = index;
    restorationFeedbackStartedAt = performance.now();
    restorationFeedbackUntil = restorationFeedbackStartedAt + RESTORATION_FEEDBACK_DURATION;
    const nextMechanism = mechanisms.findIndex((item) => !item.activated && canInteractWith(item));
    if (nextMechanism >= 0) selectedMechanism = nextMechanism;
  }
  render();
  if (mechanism.activated) scheduleFeedbackAnimation(restorationFeedbackUntil);
  const { completed, remaining } = getRestorationProgress();
  if (mechanism.activated) {
    const unlockedArea = mechanism.type === "gear"
      ? " West Passage unlocked."
      : " East Passage unlocked.";
    announce(`${mechanism.label} aligned at mark ${mechanism.position + 1}. Restoration successful.${unlockedArea} ${completed} complete, ${remaining} remaining.`);
  } else {
    announce(`${mechanism.label} moved to mark ${mechanism.position + 1} of ${MECHANISM_POSITION_COUNT}. Align it to mark ${mechanism.target + 1}.`);
  }
}

function mechanismAtPointer(event) {
  const point = canvasPointFromPointer(event);
  return mechanisms.findIndex((mechanism) => Math.hypot(point.x - mechanism.x, point.y - mechanism.y) <= 28);
}

canvas.addEventListener("pointerdown", (event) => {
  if (event.button !== 0) return;
  const point = canvasPointFromPointer(event);
  if (isWithinLevelButton(point)) {
    if (currentLevel === 1 && getRestorationProgress().remaining === 0) {
      canvas.focus();
      startLevelTwo();
      return;
    }
    if (currentLevel === 2 && level2Expired) {
      canvas.focus();
      retryLevelTwo();
      return;
    }
  }
  const index = mechanismAtPointer(event);
  if (index < 0) return;
  canvas.focus();
  interactWithMechanism(index);
});

canvas.addEventListener("pointermove", (event) => {
  const point = canvasPointFromPointer(event);
  if (isWithinLevelButton(point)
    && ((currentLevel === 1 && getRestorationProgress().remaining === 0)
      || (currentLevel === 2 && level2Expired))) {
    canvas.style.cursor = "pointer";
    return;
  }
  const index = mechanismAtPointer(event);
  canvas.style.cursor = index < 0
    ? "default"
    : canInteractWith(mechanisms[index]) && !mechanisms[index].activated
      ? "pointer"
      : "not-allowed";
  if (index >= 0 && selectedMechanism !== index) {
    selectedMechanism = index;
    render();
  }
});

canvas.addEventListener("pointerleave", () => {
  canvas.style.cursor = "default";
});

canvas.addEventListener("keydown", (event) => {
  const movementKey = event.key.toLowerCase();
  if (currentLevel === 2 && ["w", "a", "s", "d"].includes(movementKey)) {
    event.preventDefault();
    if (!level2Expired && !level2Complete && performance.now() >= blockerLockoutUntil) {
      movementKeys.add(movementKey);
    }
    return;
  }
  if (event.key.toLowerCase() === "r" && currentLevel === 2 && level2Expired) {
    event.preventDefault();
    retryLevelTwo();
    return;
  }
  if (event.key === "ArrowRight" || event.key === "ArrowDown") {
    event.preventDefault();
    selectedMechanism = (selectedMechanism + 1) % mechanisms.length;
    render();
    announce(`Selected ${mechanisms[selectedMechanism].label}. ${mechanismStatus(mechanisms[selectedMechanism])}. Press Enter or Space to interact.`);
    return;
  }
  if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
    event.preventDefault();
    selectedMechanism = (selectedMechanism + mechanisms.length - 1) % mechanisms.length;
    render();
    announce(`Selected ${mechanisms[selectedMechanism].label}. ${mechanismStatus(mechanisms[selectedMechanism])}. Press Enter or Space to interact.`);
    return;
  }
  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    if (currentLevel === 1 && getRestorationProgress().remaining === 0) {
      startLevelTwo();
      return;
    }
    if (currentLevel === 2 && level2Expired) {
      retryLevelTwo();
      return;
    }
    interactWithMechanism(selectedMechanism);
    return;
  }
  if (["1", "2", "3"].includes(event.key)) {
    event.preventDefault();
    interactWithMechanism(Number(event.key) - 1);
  }
});

canvas.addEventListener("keyup", (event) => {
  movementKeys.delete(event.key.toLowerCase());
});

canvas.addEventListener("blur", () => {
  movementKeys.clear();
});

render();
