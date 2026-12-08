import './style.css';
import { Controls } from './controls';
import { GameRenderer } from './renderer';
import { BattleAudio } from './audio';
import { Simulation, MAGAZINE } from './simulation';

const element = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
type Screen = 'start' | 'battle' | 'result';

function boot() {
  const renderer = new GameRenderer(element('world'));
  const controls = new Controls(element('app'));
  let simulation = new Simulation();
  let screen: Screen = 'start';
  let lastTime = performance.now();
  let hitUntil = 0;
  let damageUntil = 0;
  let oldHp = 100, oldShield = 0;
  const audio = new BattleAudio();
  let recoil = 0, damageKick = 0, lastDamageEffect = -Infinity;
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const viewPitch = () => Math.max(-0.85, Math.min(0.95, controls.pitch + (reducedMotion.matches ? 0 : recoil * 0.085 + Math.sin(damageKick * 19) * damageKick * 0.014)));
  const viewYaw = () => controls.yaw + (reducedMotion.matches ? 0 : Math.sin(damageKick * 31) * damageKick * 0.012);

  function setScreen(next: Screen) {
    screen = next;
    for (const name of ['start', 'battle', 'result']) element(`${name}-screen`).hidden = next !== name;
    controls.setEnabled(next === 'battle');
  }

  function start() {
    audio.unlock();
    simulation = new Simulation();
    recoil = damageKick = 0;
    lastDamageEffect = -Infinity;
    document.querySelector('.health-panel')?.classList.remove('damage-shake');
    controls.reset();
    controls.pitch = -0.055;
    oldHp = 100; oldShield = 0;
    hitUntil = damageUntil = 0;
    element('hit').textContent = '';
    setScreen('battle');
    renderer.render(simulation, controls.yaw, controls.pitch, 0);
    updateHud(performance.now());
    lastTime = performance.now();
  }

  function showResult() {
    const result = simulation.result;
    if (!result) return;
    setScreen('result');
    element('result-title').textContent = result.won ? 'VICTORY' : 'DEFEAT';
    element('result-title').style.color = result.won ? 'var(--acid)' : '#e9f2ed';
    element('result-jp').textContent = result.won ? '最後のひと玉。' : '次は、最後のひと玉へ。';
    element('rank').textContent = `#${result.rank}`;
    element('rematch').focus({ preventScroll: true });
  }

  function home() {
    simulation = new Simulation(2831);
    controls.reset();
    setScreen('start');
  }

  function updateHud(now: number) {
    const player = simulation.player;
    element('alive').textContent = String(simulation.aliveCount);
    element('hp').textContent = String(Math.max(0, Math.ceil(player.hp)));
    element('shield').textContent = String(Math.ceil(player.shield));
    element('shield-fill').style.width = `${player.shield}%`;
    if (player.shield > oldShield) audio.play('pickup');
    element('health-fill').style.width = `${Math.max(0, player.hp)}%`;
    element('health-fill').style.background = player.hp < 30 ? '#ff8c8c' : 'var(--acid)';
    element('ammo').textContent = String(player.ammo);
    element('reload-status').textContent = player.reloadRemaining > 0 ? `リロード ${player.reloadRemaining.toFixed(1)}s` : '弾薬 ∞';
    element('reload').classList.toggle('is-active', player.reloadRemaining > 0);
    const remaining = Math.ceil(simulation.zoneNextIn);
    element('zone-time').textContent = `${String(Math.floor(remaining / 60)).padStart(2, '0')}:${String(remaining % 60).padStart(2, '0')}`;
    element('zone-label').textContent = simulation.safeRadius <= 0 ? '安全地帯 消失' : simulation.zoneShrinking ? '安全地帯 縮小中' : '安全地帯 縮小まで';
    const outside = Math.hypot(player.x, player.z) > simulation.safeRadius;
    element('zone-warning').hidden = !outside;
    for (const shot of simulation.shots) {
      if (shot.shooterId === player.id) {
        recoil = 1;
        audio.play('fire');
        if (shot.hitId !== null) audio.play('hit');
      }
      if (shot.shooterId === player.id && shot.hitId !== null) {
        element('hit').textContent = shot.headshot ? 'HEADSHOT' : 'HIT';
        hitUntil = now + 260;
      }
    }
    if (player.hp < oldHp || player.shield < oldShield) {
      damageUntil = now + 180;
      const bulletHit = simulation.shots.some(shot => shot.hitId === player.id);
      if (bulletHit || now - lastDamageEffect > 450) {
        lastDamageEffect = now; damageKick = 1;
        const panel = document.querySelector<HTMLElement>('.health-panel');
        if (panel) { panel.classList.remove('damage-shake'); void panel.offsetWidth; panel.classList.add('damage-shake'); }
        audio.play('damage');
      }
    }
    if (now - lastDamageEffect > 260) document.querySelector('.health-panel')?.classList.remove('damage-shake');
    oldHp = player.hp; oldShield = player.shield;
    if (now > hitUntil) element('hit').textContent = '';
    element('damage-vignette').style.opacity = String(now < damageUntil ? 0.9 : outside ? 0.35 : 0);
  }

  element('start').addEventListener('click', start);
  element('rematch').addEventListener('click', start);
  element('back').addEventListener('click', home);
  document.addEventListener('visibilitychange', () => { lastTime = performance.now(); });
  renderer.canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    controls.setEnabled(false);
    element('fatal').hidden = false;
    element('fatal').textContent = '3D表示が中断されました。ページを再読み込みしてください。';
  });

  function frame(now: number) {
    const dt = document.hidden ? 0 : Math.min((now - lastTime) / 1000, 0.05);
    lastTime = now;
    if (screen === 'battle') {
      // Update the camera before reading the centre ray: swipes affect this shot immediately.
      recoil *= Math.exp(-42 * dt);
      damageKick *= Math.exp(-12 * dt);
      renderer.updateCamera(simulation, viewYaw(), viewPitch());
      const aim = renderer.getAim();
      const jump = dt > 0 && controls.consumeJump();
      const wasGrounded = simulation.isGrounded(simulation.player);
      simulation.update(dt, { moveX: controls.moveX, moveZ: controls.moveY, yaw: controls.yaw, pitch: controls.pitch,
        shoot: controls.firing, sprint: controls.sprint, reload: controls.consumeReload(), jump,
        aimOrigin: aim.origin, aimDirection: aim.direction });
      if (jump && wasGrounded && simulation.player.vy > 0) audio.play('jump');
      updateHud(now);
      if (simulation.result) showResult();
      renderer.render(simulation, viewYaw(), viewPitch(), dt, reducedMotion.matches ? 0 : recoil);
    } else if (screen === 'start') {
      renderer.render(simulation, -0.35, -0.12, dt);
    }
    requestAnimationFrame(frame);
  }
  home();
  requestAnimationFrame(frame);

  // Development-only seam for repeatable browser checks. Vite removes it from production.
  if (import.meta.env.DEV) {
    Object.assign(window, { __SABAGE__: { get simulation() { return simulation; }, controls, renderer, start, showResult, home, magazine: MAGAZINE } });
  }
}

try { boot(); } catch (error) {
  console.error(error);
  element('fatal').hidden = false;
  element('fatal').textContent = '3D表示を開始できませんでした。WebGL対応ブラウザでページを再読み込みしてください。';
}
