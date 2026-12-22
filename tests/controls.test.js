import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import {
  Controls,
  stickVector,
  floatingStickStartAllowed,
} from "../client/controls.js";
import { ArenaScene } from "../client/scene.js";
import { TapDashDetector } from "../client/tap-dash.js";
test("floating pads start only in the lower portrait/landscape thumb area", () => {
  for (const [w, h, ratio] of [
    [390, 844, 0.6],
    [375, 667, 0.6],
    [768, 1024, 0.6],
    [844, 390, 0.5],
    [568, 320, 0.5],
  ]) {
    const edge = h * ratio;
    assert.equal(floatingStickStartAllowed(edge - 0.1, w, h), false);
    assert.equal(floatingStickStartAllowed(edge, w, h), true);
    assert.equal(floatingStickStartAllowed(h, w, h), true);
    assert.equal(floatingStickStartAllowed(h + 1, w, h), false);
  }
  for (const y of [NaN, Infinity, -5])
    assert.equal(floatingStickStartAllowed(y, 390, 844), false);
  assert.equal(floatingStickStartAllowed(0, 390, 0), false);
});

test("a resting thumb is neutral and diagonal movement has a circular speed limit", () => {
  assert.deepEqual(stickVector(3, -4, 38), { x: 0, z: 0 });
  const slow = stickVector(12, 0, 38);
  assert.ok(slow.x > 0 && slow.x < 0.25);
  const diagonal = stickVector(80, -80, 38);
  assert.ok(Math.abs(Math.hypot(diagonal.x, diagonal.z) - 1) < 1e-9);
  assert.ok(Math.abs(diagonal.x + diagonal.z) < 1e-9);
  for (const radius of [0, -1, NaN, Infinity])
    assert.deepEqual(stickVector(20, -20, radius), { x: 0, z: 0 });
});

/** Run the real stick handlers without a browser; count synchronous layout reads. */
function withSticks(check) {
  const saved = new Map(
    [
      "document",
      "addEventListener",
      "ResizeObserver",
      "innerWidth",
      "innerHeight",
    ].map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]),
  );
  const listeners = new Map(),
    observers = [],
    listen = (type, fn) => {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    };
  const event = (type, data = {}) => ({
    type,
    pointerId: 1,
    pointerType: "touch",
    clientX: 60,
    clientY: 650,
    timeStamp: 10,
    preventDefault() {},
    ...data,
  });
  const dispatch = (type, data) => {
    const e = event(type, data);
    for (const fn of listeners.get(type) || []) fn(e);
  };
  const pad = (width) => {
    const local = new Map(),
      captured = new Set(),
      knob = { style: {} },
      classes = new Set();
    return {
      width,
      reads: 0,
      knob,
      captured,
      classes,
      style: { setProperty() {} },
      classList: {
        add: (name) => classes.add(name),
        remove: (name) => classes.delete(name),
      },
      querySelector: () => knob,
      getBoundingClientRect() {
        this.reads++;
        return { width: this.width };
      },
      addEventListener(type, fn) {
        local.set(type, fn);
      },
      fire(type, data) {
        local.get(type)?.(event(type, data));
      },
      setPointerCapture: (id) => captured.add(id),
      hasPointerCapture: (id) => captured.has(id),
      releasePointerCapture(id) {
        captured.delete(id);
        dispatch("lostpointercapture", { pointerId: id });
      },
    };
  };
  const move = pad(100),
    aim = pad(200),
    sound = [],
    controls = Object.assign(Object.create(Controls.prototype), {
      active: true,
      oneHanded: false,
      audio: { unlock() {}, play: (key) => sound.push(key) },
      joy: { x: 0, z: 0 },
      aimJoy: { x: 0, z: 0 },
      stickResets: [],
      floatingSticks: [],
    });
  try {
    Object.assign(globalThis, {
      document: { getElementById: (id) => (id === "move-stick" ? move : aim) },
      addEventListener: listen,
      ResizeObserver: class {
        constructor(callback) {
          this.callback = callback;
          observers.push(this);
        }
        observe(el) {
          this.el = el;
        }
      },
      innerWidth: 390,
      innerHeight: 844,
    });
    controls.stick("move-stick", false);
    controls.stick("aim-stick", true);
    check({
      controls,
      move,
      aim,
      dispatch,
      sound,
      resize: (el) => {
        observers.find((o) => o.el === el).callback();
      },
    });
  } finally {
    for (const [key, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  }
}

test("independent captured sticks keep their vectors without reading layout on pointer moves", () => {
  withSticks(({ controls: c, move, aim, dispatch, sound }) => {
    move.fire("pointerdown", { pointerId: 1, clientX: 60 });
    aim.fire("pointerdown", { pointerId: 2, clientX: 300 });
    assert.equal(move.reads, 1);
    assert.equal(aim.reads, 1);
    for (let i = 0; i < 120; i++) {
      dispatch("pointermove", { pointerId: 1, clientX: 95 });
      dispatch("pointermove", { pointerId: 2, clientX: 300, clientY: 580 });
    }
    assert.deepEqual(c.joy, { x: 1, z: 0 });
    assert.deepEqual(c.aimJoy, { x: 0, z: -1 });
    assert.equal(c.charge, true);
    assert.deepEqual(sound, ["charge"]);
    assert.equal(
      move.reads,
      1,
      "120 move events use the gesture's cached size",
    );
    assert.equal(aim.reads, 1, "aim movement never measures after knob writes");
    dispatch("pointerup", { pointerId: 1, clientX: 95 });
    assert.deepEqual(c.joy, { x: 0, z: 0 });
    assert.deepEqual(c.aimJoy, { x: 0, z: -1 });
    assert.equal(c.charge, true);
    assert.equal(move.captured.size, 0);
    dispatch("pointercancel", { pointerId: 2 });
    assert.equal(c.charge, false);
    assert.equal(c.cancelShot, true);
    assert.deepEqual(c.aimJoy, { x: 0, z: 0 });
    assert.equal(aim.captured.size, 0);
    assert.equal(move.knob.style.transform, "");
    assert.equal(aim.knob.style.transform, "");
    dispatch("pointermove", { pointerId: 1, clientX: 180 });
    dispatch("pointermove", { pointerId: 2, clientX: 380 });
    assert.deepEqual(c.joy, { x: 0, z: 0 });
    assert.deepEqual(c.aimJoy, { x: 0, z: 0 });
  });
});

test("pad size changes refresh active gestures and inactive settings apply at the next press", () => {
  withSticks(({ controls: c, move, dispatch, resize }) => {
    move.fire("pointerdown", { clientX: 60 });
    dispatch("pointermove", { clientX: 95 });
    assert.equal(c.joy.x, 1);
    move.width = 200;
    resize(move);
    dispatch("pointermove", { clientX: 95 });
    assert.ok(Math.abs(c.joy.x - 0.3902439024390244) < 1e-9);
    assert.equal(move.reads, 2);
    dispatch("lostpointercapture", { pointerId: 1 });
    assert.deepEqual(c.joy, { x: 0, z: 0 });
    move.width = 50;
    resize(move);
    assert.equal(
      move.reads,
      2,
      "inactive resizing needs no synchronous measurement",
    );
    move.fire("pointerdown", { pointerId: 3, clientX: 60 });
    dispatch("pointermove", { pointerId: 3, clientX: 77.5 });
    assert.equal(
      c.joy.x,
      1,
      "the next gesture measures the newly selected size",
    );
    assert.equal(move.reads, 3);
    c.stickResets.forEach((reset) => reset());
    assert.deepEqual(c.joy, { x: 0, z: 0 });
    assert.equal(move.captured.size, 0);
  });
});

test("floating sticks can share canvas capture without releasing the other finger", () => {
  withSticks(({ controls: c, dispatch }) => {
    const captured = new Set();
    const canvas = {
      setPointerCapture: (id) => captured.add(id),
      hasPointerCapture: (id) => captured.has(id),
      releasePointerCapture(id) {
        captured.delete(id);
        dispatch("lostpointercapture", { pointerId: id });
      },
    };
    for (const [i, pointerId, clientX] of [
      [0, 3, 60],
      [1, 4, 300],
    ])
      c.floatingSticks[i].begin(
        {
          pointerId,
          pointerType: "touch",
          clientX,
          clientY: 650,
          timeStamp: 10,
          preventDefault() {},
        },
        canvas,
      );
    assert.deepEqual(captured, new Set([3, 4]));
    dispatch("pointermove", { pointerId: 3, clientX: 95 });
    dispatch("pointermove", { pointerId: 4, clientX: 300, clientY: 580 });
    dispatch("pointerup", { pointerId: 3, clientX: 95 });
    assert.deepEqual(captured, new Set([4]));
    assert.equal(c.charge, true);
    assert.deepEqual(c.aimJoy, { x: 0, z: -1 });
    dispatch("pointerup", { pointerId: 4, clientX: 300, clientY: 580 });
    assert.equal(captured.size, 0);
    assert.equal(c.charge, false);
    assert.deepEqual(c.releasedAim, { x: 0, z: -1 });
  });
});

test("unmeasurable pads stay neutral until ResizeObserver supplies their visible size", () => {
  withSticks(({ controls: c, move, dispatch, resize }) => {
    move.width = 0;
    move.fire("pointerdown", { clientX: 60 });
    dispatch("pointermove", { clientX: 95 });
    assert.deepEqual(c.joy, { x: 0, z: 0 });
    assert.equal(move.knob.style.transform, "translate(0px,0px)");
    move.width = 100;
    resize(move);
    dispatch("pointermove", { clientX: 95 });
    assert.deepEqual(c.joy, { x: 1, z: 0 });
    assert.equal(move.reads, 2);
    move.width = NaN;
    resize(move);
    dispatch("pointermove", { clientX: 60 });
    assert.deepEqual(c.joy, { x: 0, z: 0 });
  });
});

function touchControls() {
  return Object.assign(Object.create(Controls.prototype), {
    active: true,
    keys: new Set(),
    isTouch: true,
    joy: { x: 1, z: 0 },
    aimJoy: { x: 0, z: 0 },
    angle: 0.7,
    charge: false,
    releasedAim: null,
    autoFire: false,
    mouse: { x: 0, y: 0 },
    scene: {
      aimAt() {
        throw new Error("touch must not use a stale mouse position");
      },
      aimFromStick(x, z) {
        return Math.atan2(z, x);
      },
    },
  });
}
test("one-finger heal retries are bounded and classic/focus/help never auto-heal", () => {
  const c = touchControls();
  c.oneHanded = c.autoHeal = true;
  c.autoHealAt = -Infinity;
  const me = { alive: true, hp: 40, maxHp: 150, healCd: 0, levelGuard: 0 };
  assert.equal(c.sample(me, null).heal, true);
  for (let i = 0; i < 60; i++) assert.equal(c.sample(me, null).heal, false);
  for (const changes of [
    { oneHanded: false },
    { autoHeal: false },
    { focused: false },
    { active: false },
  ]) {
    Object.assign(
      c,
      {
        oneHanded: true,
        autoHeal: true,
        focused: true,
        active: true,
        autoHealAt: -Infinity,
      },
      changes,
    );
    assert.equal(c.sample(me, null).heal, false);
  }
  Object.assign(c, {
    oneHanded: true,
    autoHeal: true,
    focused: true,
    active: true,
    autoHealAt: -Infinity,
  });
  c.heal = true;
  c.autoHeal = false;
  assert.equal(c.sample(me, null).heal, true, "the manual button still works");
});

test("overpull uses the movement direction once and consumes attempts during cooldown", () => {
  withSticks(({ controls: c, move, dispatch }) => {
    c.oneHanded = c.overpullDash = true;
    c.latestMe = { alive: true, dashCd: 0, levelGuard: 0 };
    move.fire("pointerdown");
    dispatch("pointermove", { clientX: 95 });
    assert.equal(c.dash, undefined);
    dispatch("pointermove", { clientX: 180 });
    assert.equal(c.dash, true);
    assert.deepEqual(c.dashVector, { x: 1, z: 0 });
    c.dash = false;
    dispatch("pointermove", { clientX: 190 });
    assert.equal(c.dash, false);
    dispatch("pointermove", { clientX: 60 });
    c.latestMe.dashCd = 1;
    dispatch("pointermove", { clientX: 180 });
    assert.equal(c.dash, false);
    c.latestMe.dashCd = 0;
    dispatch("pointermove", { clientX: 190 });
    assert.equal(c.dash, false, "cooldown expiry cannot dodge a held finger");
    dispatch("pointercancel");
    move.fire("pointerdown", { pointerId: 3 });
    dispatch("pointermove", { pointerId: 3, clientX: -60 });
    assert.equal(c.dash, true);
    assert.deepEqual(c.dashVector, { x: -1, z: 0 });
  });
});

test("touch walking faces movement instead of the old mouse position", () => {
  const c = touchControls();
  assert.equal(c.sample({ alive: true }, null).angle, 0);
  c.joy = { x: 0, z: -1 };
  assert.equal(c.sample({ alive: true }, null).angle, -Math.PI / 2);
});
test("a held countdown direction starts on live combat without queueing abilities", () => {
  const c = touchControls();
  c.autoHeal = false;
  c.autoFire = true;
  c.oneHanded = true;
  c.dash = c.heal = true;
  const me = {
    id: "me",
    alive: true,
    x: 0,
    z: 0,
    hp: 150,
    maxHp: 150,
    upgrades: {},
  };
  const waiting = { players: [me], match: { phase: "waiting" } };
  const paused = c.sample(me, waiting);
  assert.equal(paused.x, 0);
  assert.equal(paused.z, 0);
  assert.equal(paused.dash, false);
  assert.equal(paused.heal, false);
  assert.equal(paused.autoFire, false);
  const live = c.sample(me, { ...waiting, match: { phase: "playing" } });
  assert.ok(live.x > 0);
  assert.equal(live.dash, false);
  assert.equal(live.heal, false);
  assert.equal(live.autoFire, true);
});
test("touch releases during countdown cannot queue shots or bridge a double-tap dodge", () => {
  withSticks(({ controls: c, move, aim, dispatch }) => {
    c.oneHanded = c.doubleTapDash = true;
    c.tapDash = new TapDashDetector();
    c.latestState = { match: { phase: "waiting" } };
    move.fire("pointerdown", { timeStamp: 100 });
    dispatch("pointerup", { timeStamp: 140 });
    aim.fire("pointerdown", { pointerId: 2, clientX: 300, timeStamp: 150 });
    dispatch("pointerup", { pointerId: 2, clientX: 300, timeStamp: 180 });
    assert.notEqual(c.quickShot, true);
    assert.notEqual(c.dash, true);
    // The match starts before the next sampled frame. The old tap must not carry over.
    c.latestState.match.phase = "playing";
    move.fire("pointerdown", { pointerId: 3, timeStamp: 200 });
    dispatch("pointerup", { pointerId: 3, timeStamp: 240 });
    assert.notEqual(c.dash, true);
    move.fire("pointerdown", { pointerId: 4, timeStamp: 300 });
    dispatch("pointerup", { pointerId: 4, timeStamp: 340 });
    assert.equal(c.dash, true, "fresh live gestures still dodge");
    aim.fire("pointerdown", { pointerId: 5, clientX: 300, timeStamp: 400 });
    dispatch("pointerup", { pointerId: 5, clientX: 300, timeStamp: 440 });
    assert.equal(c.quickShot, true, "a fresh live aim tap still shoots");
  });
});
test("walking and aiming remain independent when either stick is released", () => {
  const c = touchControls();
  c.charge = true;
  c.aimJoy = { x: 0, z: -1 };
  let input = c.sample({ alive: true }, null);
  assert.equal(input.x, 1);
  assert.equal(input.angle, -Math.PI / 2);
  c.joy = { x: 0, z: 0 };
  input = c.sample({ alive: true }, null);
  assert.equal(input.x, 0);
  assert.equal(input.charge, true);
  c.joy = { x: 1, z: 0 };
  c.charge = false;
  c.aimJoy = { x: 0, z: 0 };
  input = c.sample({ alive: true }, null);
  assert.equal(input.x, 1);
  assert.equal(input.charge, false);
  assert.equal(input.angle, 0, "the torso follows walking after aiming ends");
});

test("the release keeps the aimed shot, then walking and quick taps cannot lock the torso", () => {
  const c = touchControls();
  c.releasedAim = { x: 0, z: -1 };
  assert.equal(c.sample({ alive: true }, null).angle, -Math.PI / 2);
  assert.equal(c.sample({ alive: true }, null).angle, 0);
  const me = { id: "me", x: 0, z: 0, alive: true };
  const target = { id: "enemy", x: 0, z: -10, alive: true, hp: 10 };
  c.quickShot = true;
  assert.equal(c.sample(me, { players: [me, target] }).angle, -Math.PI / 2);
  c.joy = { x: 0, z: 1 };
  assert.equal(c.sample(me, { players: [me, target] }).angle, Math.PI / 2);
});

test("one-handed fire aims at valid enemies without changing movement or manual aim", () => {
  const c = touchControls();
  const me = { id: "me", x: 0, z: 0, alive: true };
  const target = { id: "enemy", x: 0, z: -10, alive: true, hp: 10 };
  const state = { players: [me, target] };
  c.setAutoFire(true);
  let input = c.sample(me, state);
  assert.equal(input.autoFire, true);
  assert.equal(input.angle, -Math.PI / 2);
  assert.equal(input.x, 1);
  c.charge = true;
  c.aimJoy = { x: -1, z: 0 };
  input = c.sample(me, state);
  assert.equal(
    input.angle,
    Math.PI,
    "manual aim wins over the automatic target",
  );
  assert.equal(input.charge, true);
  c.charge = false;
  c.setAutoFire(false);
  input = c.sample(me, state);
  assert.equal(input.autoFire, false);
  assert.equal(input.angle, 0);
});

test("automatic fire is suspended during help, focus loss and death", () => {
  const c = touchControls();
  c.setAutoFire(true);
  c.focused = false;
  c.cancelShot = true;
  let input = c.sample({ alive: true }, null);
  assert.equal(input.autoFire, false);
  assert.equal(input.cancelShot, true);
  c.focused = true;
  c.active = false;
  c.cancelShot = true;
  input = c.sample({ alive: true }, null);
  assert.equal(input.autoFire, false);
  assert.equal(input.cancelShot, true);
  c.active = true;
  assert.equal(c.sample({ alive: false }, null).autoFire, false);
  assert.equal(c.sample({ alive: true }, null).autoFire, true);
});

test("diagonal joystick directions match the tilted camera on portrait and landscape screens", () => {
  const previous = [globalThis.innerWidth, globalThis.innerHeight];
  try {
    for (const [width, height] of [
      [390, 844],
      [844, 390],
    ]) {
      globalThis.innerWidth = width;
      globalThis.innerHeight = height;
      const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 180);
      camera.position.set(5, 32, 28);
      camera.lookAt(5, 0, 4);
      camera.updateMatrixWorld();
      const scene = Object.assign(Object.create(ArenaScene.prototype), {
        camera,
        screenOrigin: new THREE.Vector3(),
        pointer: new THREE.Vector2(),
        ray: new THREE.Raycaster(),
        intersection: new THREE.Vector3(),
        groundPlane: new THREE.Plane(new THREE.Vector3(0, 1, 0), 0),
        target: new THREE.Vector3(5, 0, 4),
      });
      const radius = scene.networkRadius();
      for (const x of [-1, 1])
        for (const y of [-1, 1]) {
          scene.ray.setFromCamera(new THREE.Vector2(x, y), camera);
          scene.ray.ray.intersectPlane(scene.groundPlane, scene.intersection);
          assert.ok(
            Math.hypot(scene.intersection.x - 5, scene.intersection.z - 4) <=
              radius,
            "interest area must cover visible landscape corners",
          );
        }
      const p = { x: 4, z: 3 };
      for (const [x, z] of [
        [1, -1],
        [-1, 1],
        [1, 0],
        [0, -1],
      ]) {
        const angle = scene.aimFromStick(x, z, p);
        const a = new THREE.Vector3(p.x, 0, p.z).project(camera);
        const b = new THREE.Vector3(
          p.x + Math.cos(angle),
          0,
          p.z + Math.sin(angle),
        ).project(camera);
        const screenAngle = Math.atan2(
          -(b.y - a.y) * height,
          (b.x - a.x) * width,
        );
        const error = Math.atan2(
          Math.sin(screenAngle - Math.atan2(z, x)),
          Math.cos(screenAngle - Math.atan2(z, x)),
        );
        assert.ok(
          Math.abs(error) < 1e-8,
          `thumb direction must match screen in ${width}x${height}`,
        );
      }
    }
  } finally {
    [globalThis.innerWidth, globalThis.innerHeight] = previous;
  }
});

test("a drag that starts on a level card hands the finger to the walking stick", () => {
  withSticks(({ controls: c, move, dispatch }) => {
    const card = { id: "card" };
    // The card saw the touch land at x=60 and then move 20 px to the right.
    const began = c.walkFrom(
      { pointerId: 7, clientX: 80, clientY: 650, timeStamp: 30 },
      { x: 60, y: 650, timeStamp: 10 },
    );
    assert.equal(began, true);
    assert.ok(move.captured.has(7));
    assert.ok(c.joy.x > 0, "walking starts at once");
    // The card's own capture loss right after the hand-over must not stop it.
    dispatch("lostpointercapture", { pointerId: 7, target: card });
    dispatch("pointermove", { pointerId: 7, clientX: 95 });
    assert.equal(c.joy.x, 1);
    dispatch("pointerup", { pointerId: 7, clientX: 95 });
    assert.deepEqual(c.joy, { x: 0, z: 0 });
  });
});

test("a card drag outside the thumb area does not start walking", () => {
  withSticks(({ controls: c, move }) => {
    assert.equal(
      c.walkFrom(
        { pointerId: 8, clientX: 80, clientY: 120 },
        { x: 60, y: 100, timeStamp: 0 },
      ),
      false,
    );
    assert.equal(move.captured.size, 0);
    assert.deepEqual(c.joy, { x: 0, z: 0 });
  });
});
