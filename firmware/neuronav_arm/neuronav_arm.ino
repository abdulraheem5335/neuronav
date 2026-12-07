// Neuronav ESP32 arm firmware (fork of esp32-servo-arm with safety changes).
//
// Changes vs. the original:
//  * NON-BLOCKING motion: commands set target angles; loop() steps 1 degree per STEP_MS per servo,
//    so the WebSocket is always serviced and "stop"/"estop" act immediately.
//  * HEARTBEAT WATCHDOG: motion is only accepted while the host has sent a command or "hb" within
//    WATCHDOG_MS. If the host goes quiet (crash, Wi-Fi drop) the arm holds where it is.
//  * DISCONNECT = HOLD: when the controlling client disconnects, targets freeze.
//  * LATCHING E-STOP: "estop" freezes the arm and ignores motion until "rearm".
//  * "stop" really stops (targets := current positions).
//  * Wi-Fi STATION mode (join a phone hotspot so the laptop keeps internet), with the original
//    access point as fallback if the hotspot is not found within WIFI_TIMEOUT_MS.
//  * Status reply: "pos:<base>,<arm>,<grip>,<STATE>" with STATE in OK | ESTOP | STALE.
//
// Protocol (text frames): left | right | up | down | home | stop | estop | rearm | hb | grasp | release
// The gripper servo has no claw fitted on our arm; grasp/release are kept for compatibility only.
//
// Hardware safety (not optional): 5 V >= 3 A servo supply, 1000 uF across the servo rail, common
// ground with the ESP32, and an inline kill switch on servo power.

#include <WiFi.h>
#include <WebSocketsServer.h>
#include <ESP32Servo.h>

// ---------------- configuration ----------------
const char* STA_SSID = "NEURONAV-HOTSPOT";   // phone hotspot / router (change)
const char* STA_PASS = "change-me-please";
const char* AP_SSID  = "Neuronav-Arm";       // fallback access point
const char* AP_PASS  = "change-me-too";      // >= 8 chars; do not reuse the public one
const uint32_t WIFI_TIMEOUT_MS = 10000;

const int PIN_BASE = 13, PIN_ARM = 12, PIN_GRIP = 14;
const int BASE_MIN = 20, BASE_MAX = 160;
const int ARM_MIN  = 30, ARM_MAX  = 150;
const int GRIP_OPEN = 10, GRIP_CLOSE = 100;
const int HOME_BASE = 90, HOME_ARM = 90;
const int STEP_DEG = 3;          // degrees per motion command (matches ArmLimits.step)
const uint32_t STEP_MS = 15;     // ms per 1-degree micro-step (smooth motion)
const uint32_t WATCHDOG_MS = 1000;

// ---------------- state ----------------
Servo servoBase, servoArm, servoGrip;
WebSocketsServer webSocket(81);

struct Joint {
  Servo* servo; int pos; int target; int lo; int hi;
};
Joint base{&servoBase, HOME_BASE, HOME_BASE, BASE_MIN, BASE_MAX};
Joint arm {&servoArm,  HOME_ARM,  HOME_ARM,  ARM_MIN,  ARM_MAX};
Joint grip{&servoGrip, GRIP_OPEN, GRIP_OPEN, GRIP_OPEN, GRIP_CLOSE};

bool attached = false;
bool estopped = false;
int controller = -1;             // client number that last sent a command
uint32_t lastHeard = 0;          // millis() of the last command/heartbeat
uint32_t lastStep = 0;

bool alive() { return millis() - lastHeard < WATCHDOG_MS; }

void attachAll() {
  if (attached) return;
  ESP32PWM::allocateTimer(0);
  servoBase.setPeriodHertz(50); servoArm.setPeriodHertz(50); servoGrip.setPeriodHertz(50);
  servoBase.attach(PIN_BASE, 500, 2400);
  servoArm.attach(PIN_ARM, 500, 2400);
  servoGrip.attach(PIN_GRIP, 500, 2400);
  servoBase.write(base.pos); servoArm.write(arm.pos); servoGrip.write(grip.pos);
  attached = true;
}

void holdAll() { base.target = base.pos; arm.target = arm.pos; grip.target = grip.pos; }

void setTarget(Joint& j, int t) { j.target = constrain(t, j.lo, j.hi); }

const char* stateName() { return estopped ? "ESTOP" : (alive() ? "OK" : "STALE"); }

void sendStatus(uint8_t num) {
  String s = "pos:" + String(base.pos) + "," + String(arm.pos) + "," + String(grip.pos) + "," + stateName();
  webSocket.sendTXT(num, s);
}

void handleCommand(uint8_t num, const String& cmd) {
  lastHeard = millis();
  controller = num;
  if (cmd == "hb") { sendStatus(num); return; }
  if (cmd == "estop") { estopped = true; holdAll(); sendStatus(num); return; }
  if (cmd == "rearm") { estopped = false; holdAll(); sendStatus(num); return; }
  if (cmd == "stop")  { holdAll(); sendStatus(num); return; }
  if (estopped) { sendStatus(num); return; }   // ignore motion while latched

  attachAll();
  if      (cmd == "left")    setTarget(base, base.target - STEP_DEG);
  else if (cmd == "right")   setTarget(base, base.target + STEP_DEG);
  else if (cmd == "up")      setTarget(arm,  arm.target + STEP_DEG);
  else if (cmd == "down")    setTarget(arm,  arm.target - STEP_DEG);
  else if (cmd == "grasp")   setTarget(grip, GRIP_CLOSE);
  else if (cmd == "release") setTarget(grip, GRIP_OPEN);
  else if (cmd == "home")  { setTarget(base, HOME_BASE); setTarget(arm, HOME_ARM); setTarget(grip, GRIP_OPEN); }
  sendStatus(num);
}

void onWebSocketEvent(uint8_t num, WStype_t type, uint8_t* payload, size_t length) {
  switch (type) {
    case WStype_TEXT:
      handleCommand(num, String((char*)payload).substring(0, length));
      break;
    case WStype_DISCONNECTED:
      if ((int)num == controller) { holdAll(); controller = -1; lastHeard = 0; }
      break;
    default:
      break;
  }
}

void stepJoint(Joint& j) {
  if (j.pos == j.target) return;
  j.pos += (j.target > j.pos) ? 1 : -1;
  j.servo->write(j.pos);
}

void setupWifi() {
  WiFi.mode(WIFI_STA);
  WiFi.begin(STA_SSID, STA_PASS);
  uint32_t t0 = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - t0 < WIFI_TIMEOUT_MS) delay(200);
  if (WiFi.status() == WL_CONNECTED) {
    Serial.print("STA connected, IP: ");
    Serial.println(WiFi.localIP());   // put ws://<this-ip>:81 in the Neuronav Settings page
  } else {
    WiFi.mode(WIFI_AP);
    WiFi.softAP(AP_SSID, AP_PASS);
    Serial.print("Hotspot not found; AP mode, IP: ");
    Serial.println(WiFi.softAPIP());
  }
}

void setup() {
  Serial.begin(115200);
  setupWifi();
  webSocket.begin();
  webSocket.onEvent(onWebSocketEvent);
  Serial.println("Neuronav arm ready (non-blocking, watchdog on).");
}

void loop() {
  webSocket.loop();
  if (!alive() || estopped) holdAll();   // watchdog: silence from the host = hold position
  uint32_t now = millis();
  if (attached && now - lastStep >= STEP_MS) {
    lastStep = now;
    stepJoint(base); stepJoint(arm); stepJoint(grip);
  }
}
