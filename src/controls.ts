// A small touch slop protects stationary fire from finger jitter; once a
// drag begins it tracks continuously, even back inside the button.
export const FIRE_TOUCH_SLOP=2;
export const TOUCH_LOOK_GAIN=.005;
export const FIRE_LOOK_GAIN=.007;
export type FireDrag={x:number;y:number;active:boolean};
export function fireDragDelta(a:FireDrag,x:number,y:number):{dx:number;dy:number}{
  let dx=x-a.x,dy=y-a.y;
  if(!a.active){
    const d=Math.hypot(dx,dy);
    if(d<=FIRE_TOUCH_SLOP)return {dx:0,dy:0};
    const k=1-FIRE_TOUCH_SLOP/d;dx*=k;dy*=k;a.active=true;
  }
  a.x=x;a.y=y;return {dx,dy};
}
export function touchLookGain(firing:boolean,scoped:boolean):number{
  return firing&&!scoped?FIRE_LOOK_GAIN:TOUCH_LOOK_GAIN;
}

/** Independent pointer ownership keeps look, movement and fire usable together. */
export class Controls {
  yaw = 0;
  pitch = 0;

  private enabled = false;
  private readonly keys = new Set<string>();
  private readonly cleanups: Array<() => void> = [];
  private readonly joystick: HTMLElement;
  private readonly stick: HTMLElement;
  private readonly lookPad: HTMLElement;
  private readonly fireButton: HTMLElement;
  private readonly jumpButton: HTMLElement;
  private readonly scopeButton: HTMLElement;
  private movePointer: number | null = null;
  private lookPointer: number | null = null;
  private firePointer: number | null = null;
  private fireAim: FireDrag | null = null;
  private mouseFiring = false;
  private mousePosition: {x:number;y:number} | null = null;
  private lookX = 0;
  private lookY = 0;
  private joyX = 0;
  private joyY = 0;
  private joystickSprint = false;
  private sneakToggle=false;
  private moveTap:{x:number;y:number;at:number;valid:boolean}|null=null;
  get sneaking():boolean{return this.enabled&&this.sneakToggle;}
  private jumpPending = false;
  private scopeToggle = false;
  private scopeAllowed=false;
  get scoped(): boolean { return this.enabled && this.scopeAllowed && this.scopeToggle; }
  setScopeAllowed(allowed:boolean):void{
    this.scopeAllowed=allowed;this.scopeToggle=false;this.scopeButton.hidden=!allowed;this.updateButtons();
  }

  constructor(private readonly root: HTMLElement) {
    const required = (id: string): HTMLElement => {
      const element = root.querySelector<HTMLElement>(`#${id}`);
      if (!element) throw new Error(`Missing control #${id}`);
      return element;
    };
    this.joystick = required('joystick');
    this.stick = required('stick');
    this.lookPad = required('look-pad');
    this.fireButton = required('fire');
    this.jumpButton = required('jump');
    this.scopeButton = required('scope');
    this.scopeButton.hidden=true;
    root.style.touchAction = 'none';
    root.style.userSelect = 'none';
    for (const element of [this.joystick, this.lookPad, this.fireButton, this.jumpButton, this.scopeButton]) {
      element.style.touchAction = 'none';
    }
    this.listen(this.joystick, 'pointerdown', this.onMoveDown);
    this.listen(this.lookPad, 'pointerdown', this.onLookDown);
    this.listen(this.fireButton, 'pointerdown', this.onFireDown);
    this.listen(this.jumpButton, 'pointerdown', this.onJumpDown);
    this.listen(this.scopeButton, 'pointerdown', this.onScopeDown);
    this.listen(this.jumpButton, 'click', this.onJumpClick);
    this.listen(this.scopeButton, 'click', this.onScopeClick);
    this.listen(root, 'mousedown', this.onMouseDown);
    this.listen(window, 'mouseup', this.onMouseUp);
    this.listen(root, 'mousemove', this.onMouseMove);
    this.listen(root, 'mouseleave', () => { this.mousePosition = null; });
    this.listen(window, 'pointermove', this.onPointerMove, { passive: false });
    this.listen(window, 'pointerup', this.onPointerUp);
    this.listen(window, 'pointercancel', this.onPointerCancel);
    this.listen(this.fireButton, 'lostpointercapture', this.onPointerCancel);
    this.listen(window, 'keydown', this.onKeyDown);
    this.listen(window, 'keyup', this.onKeyUp);
    this.listen(window, 'blur', this.clearInput);
    this.listen(document, 'visibilitychange', this.onVisibilityChange);
    this.listen(document, 'pointerlockchange', this.onPointerLockChange);
    this.listen(root, 'contextmenu', this.preventBrowserGesture);
    this.listen(root, 'dragstart', this.preventBrowserGesture);
    this.listen(root, 'selectstart', this.preventBrowserGesture);
    this.listen(root, 'touchmove', this.preventBrowserGesture, { passive: false });
    // Safari emits gesture events in addition to pointer events for pinch zoom.
    this.listen(root, 'gesturestart', this.preventBrowserGesture, { passive: false });
    this.listen(root, 'gesturechange', this.preventBrowserGesture, { passive: false });
    this.updateButtons();
  }

  /** Camera-relative strafe: positive is right. Normalized across keyboard and touch. */
  get moveX(): number {
    const x = this.joyX + Number(this.keys.has('KeyD')) - Number(this.keys.has('KeyA'));
    const y = -this.joyY + Number(this.keys.has('KeyW')) - Number(this.keys.has('KeyS'));
    return x / Math.max(1, Math.hypot(x, y));
  }

  /** Camera-relative movement: positive is forward. */
  get moveY(): number {
    const x = this.joyX + Number(this.keys.has('KeyD')) - Number(this.keys.has('KeyA'));
    const y = -this.joyY + Number(this.keys.has('KeyW')) - Number(this.keys.has('KeyS'));
    return y / Math.max(1, Math.hypot(x, y));
  }

  get firing(): boolean {
    return this.enabled && (this.firePointer !== null || this.mouseFiring);
  }

  get sprint(): boolean {
    return this.enabled && !this.sneaking && (this.joystickSprint || this.keys.has('ShiftLeft') || this.keys.has('ShiftRight'));
  }

  consumeJump(): boolean {
    const pending = this.jumpPending;
    this.jumpPending = false;
    return pending;
  }


  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    this.clearInput();
    if (!enabled) this.releaseMouseLock();
  }

  /** Request from a genuine desktop click; unlocked look remains usable if denied. */
  requestMouseLock(): void {
    if (!document.pointerLockElement && this.root.requestPointerLock) {
      try {
        const request = this.root.requestPointerLock() as Promise<void> | undefined;
        request?.catch(() => {});
      } catch { /* Embedded browsers can deny pointer lock. */ }
    }
  }

  releaseMouseLock(): void {
    if (document.pointerLockElement === this.root) document.exitPointerLock();
  }

  reset(): void {
    this.clearInput();
    this.yaw = 0;
    this.pitch = 0;
  }

  dispose(): void {
    this.setEnabled(false);
    this.cleanups.splice(0).forEach((cleanup) => cleanup());
  }

  private listen(target: EventTarget, type: string, listener: (event: any) => void, options?: AddEventListenerOptions): void {
    target.addEventListener(type, listener, options);
    this.cleanups.push(() => target.removeEventListener(type, listener, options));
  }

  private capture(element: HTMLElement, pointerId: number): void {
    try { element.setPointerCapture(pointerId); } catch { /* Pointer may already have ended. */ }
  }

  private preventBrowserGesture = (event: Event): void => {
    if (this.enabled && event.cancelable) event.preventDefault();
  };

  private onMoveDown = (event: PointerEvent): void => {
    if (!this.enabled || this.movePointer !== null || event.pointerType === 'mouse') return;
    event.preventDefault();
    event.stopPropagation();
    this.movePointer = event.pointerId;
    const b=this.joystick.getBoundingClientRect();
    this.moveTap={x:event.clientX,y:event.clientY,at:performance.now(),valid:Math.hypot(event.clientX-b.left-b.width/2,event.clientY-b.top-b.height/2)<Math.min(b.width,b.height)*.17};
    this.capture(this.joystick, event.pointerId);
    this.updateJoystick(event);
  };

  private updateJoystick(event: PointerEvent): void {
    const bounds = this.joystick.getBoundingClientRect();
    const radius = Math.max(1, Math.min(bounds.width, bounds.height) * 0.36);
    const x = (event.clientX - bounds.left - bounds.width / 2) / radius;
    const y = (event.clientY - bounds.top - bounds.height / 2) / radius;
    const length = Math.hypot(x, y);
    this.joystickSprint = length >= (this.joystickSprint ? 1.04 : 1.18);
    this.updateButtons();
    // A small dead zone prevents drifting while resting a finger at the center.
    const strength = Math.max(0, Math.min(1, (length - 0.10) / 0.90));
    this.joyX = length > 0 ? x / length * strength : 0;
    this.joyY = length > 0 ? y / length * strength : 0;
    this.stick.style.transform = `translate(${this.joyX * radius}px, ${this.joyY * radius}px)`;
  }

  private onLookDown = (event: PointerEvent): void => {
    if (!this.enabled || event.pointerType === 'mouse') return;
    event.preventDefault();
    event.stopPropagation();
    if (this.lookPointer !== null) return;
    this.lookPointer = event.pointerId;
    this.lookX = event.clientX;
    this.lookY = event.clientY;
    this.capture(this.lookPad, event.pointerId);
  };

  private onMouseDown = (event: MouseEvent): void => {
    if (!this.enabled || (event.button !== 0 && event.button !== 2)) return;
    const target = event.target;
    // Keep EXIT and other non-game buttons clickable when the cursor is unlocked.
    if (target instanceof Element && target.closest('#online-players,#arena-chat-form,button:not(#fire):not(#jump):not(#scope)')) return;
    event.preventDefault();
    this.requestMouseLock();
    if (event.button === 0) this.mouseFiring = true;
    else if(this.scopeAllowed) this.scopeToggle = !this.scopeToggle;
    this.updateButtons();
  };

  private onMouseUp = (event: MouseEvent): void => {
    if (event.button === 0) { this.mouseFiring = false; this.updateButtons(); }
  };

  private onMouseMove = (event: MouseEvent): void => {
    if (!this.enabled) return;
    if (document.pointerLockElement === this.root) {
      this.rotate(event.movementX, event.movementY, 0.0026);
      return;
    }
    const previous = this.mousePosition;
    this.mousePosition = {x:event.clientX,y:event.clientY};
    if (previous) this.rotate(event.clientX - previous.x, event.clientY - previous.y, 0.003);
  };

  private onFireDown = (event: PointerEvent): void => {
    if (!this.enabled || this.firePointer !== null || event.pointerType === 'mouse') return;
    event.preventDefault();
    event.stopPropagation();
    this.firePointer = event.pointerId;
    this.fireAim={x:event.clientX,y:event.clientY,active:false};
    this.capture(this.fireButton, event.pointerId);
    this.updateButtons();
  };

  private onJumpDown = (event: PointerEvent): void => {
    if (!this.enabled || event.pointerType === 'mouse') return;
    event.preventDefault();
    event.stopPropagation();
    this.jumpPending = true;
    this.updateButtons();
  };

  private onScopeDown = (event: PointerEvent): void => {
    if (!this.enabled || !this.scopeAllowed || event.pointerType === 'mouse') return;
    event.preventDefault();
    event.stopPropagation();
    this.scopeToggle = !this.scopeToggle;
    this.updateButtons();
  };

  private onJumpClick = (event: MouseEvent): void => {
    if (this.enabled && event.detail === 0) {
      this.jumpPending = true;
      this.updateButtons();
    }
  };

  private onScopeClick = (event: MouseEvent): void => {
    if (this.enabled && this.scopeAllowed && event.detail === 0) { this.scopeToggle = !this.scopeToggle; this.updateButtons(); }
  };

  private onPointerMove = (event: PointerEvent): void => {
    if (!this.enabled) return;
    if (event.pointerId === this.movePointer) {
      if(this.moveTap&&Math.hypot(event.clientX-this.moveTap.x,event.clientY-this.moveTap.y)>9)this.moveTap.valid=false;
      if (event.cancelable) event.preventDefault();
      this.updateJoystick(event);
      return;
    }
    if (event.pointerId === this.firePointer && this.fireAim) {
      if (event.cancelable) event.preventDefault();
      const {dx,dy}=fireDragDelta(this.fireAim,event.clientX,event.clientY);
      this.rotate(dx,dy,touchLookGain(true,this.scoped));
      return;
    }
    if (event.pointerId === this.lookPointer) {
      if (event.cancelable) event.preventDefault();
      const sensitivity = touchLookGain(this.firing,this.scoped);
      this.rotate(event.clientX - this.lookX, event.clientY - this.lookY, sensitivity);
      this.lookX = event.clientX;
      this.lookY = event.clientY;
    }
  };

  private rotate(dx: number, dy: number, sensitivity: number): void {
    if (this.scoped) sensitivity *= 0.42;
    this.yaw -= dx * sensitivity;
    this.pitch = Math.max(-0.85, Math.min(0.95, this.pitch - dy * sensitivity));
    // Keep precision stable during long matches without a visible orientation jump.
    if (Math.abs(this.yaw) > Math.PI * 2) this.yaw %= Math.PI * 2;
  }

  private onPointerUp = (event: PointerEvent): void => {
    if(event.pointerId===this.movePointer&&this.moveTap?.valid&&performance.now()-this.moveTap.at<280&&Math.hypot(event.clientX-this.moveTap.x,event.clientY-this.moveTap.y)<=9)this.sneakToggle=!this.sneakToggle;
    this.releasePointer(event.pointerId);
  };

  private onPointerCancel = (event: PointerEvent): void => {
    this.releasePointer(event.pointerId);
  };

  private releasePointer(pointerId: number): void {
    if (pointerId === this.movePointer) {
      this.movePointer = null;
      this.moveTap=null;
      this.joyX = 0;
      this.joyY = 0;
      this.joystickSprint = false;
      this.stick.style.transform = 'translate(0px, 0px)';
    }
    if (pointerId === this.lookPointer) this.lookPointer = null;
    if (pointerId === this.firePointer) { this.firePointer = null; this.fireAim=null; }
    this.updateButtons();
  }

  private onKeyDown = (event: KeyboardEvent): void => {
    if (!this.enabled || event.ctrlKey || event.metaKey || event.altKey || (event.target instanceof Element&&event.target.closest('input,textarea,select,[contenteditable]'))) return;
    if(event.code==='Space'&&event.target instanceof Element&&event.target.closest('#presence button'))return;
    if (!['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ShiftLeft', 'ShiftRight', 'Space','KeyC'].includes(event.code)) return;
    event.preventDefault();
    this.keys.add(event.code);
    if(event.code==='KeyC'&&!event.repeat)this.sneakToggle=!this.sneakToggle;
    if (event.code === 'Space' && !event.repeat) this.jumpPending = true;
    this.updateButtons();
  };

  private onKeyUp = (event: KeyboardEvent): void => {
    this.keys.delete(event.code);
    this.updateButtons();
  };

  private onVisibilityChange = (): void => {
    if (document.hidden) this.clearInput();
  };

  private onPointerLockChange = (): void => {
    this.mousePosition = null;
    if (document.pointerLockElement !== this.root) this.clearInput();
  };

  private clearInput = (): void => {
    this.keys.clear();
    this.sneakToggle=false;this.moveTap=null;
    this.movePointer = null;
    this.lookPointer = null;
    this.firePointer = null;
    this.fireAim = null;
    this.mouseFiring = false;
    this.mousePosition = null;
    this.joyX = 0;
    this.joyY = 0;
    this.joystickSprint = false;
    this.jumpPending = false;
    this.scopeToggle = false;
    this.stick.style.transform = 'translate(0px, 0px)';
    this.updateButtons();
  };

  private updateButtons(): void {
    this.joystick.classList.toggle('is-sprinting', this.sprint);
    this.joystick.classList.toggle('is-sneaking',this.sneaking);
    this.fireButton.classList.toggle('active', this.firing);
    this.scopeButton.classList.toggle('is-active', this.scoped);
    this.scopeButton.setAttribute('aria-pressed', String(this.scoped));
  }
}
