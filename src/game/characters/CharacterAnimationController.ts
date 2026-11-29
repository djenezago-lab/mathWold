import type { CharacterSimulationState } from '../../shared/types';
import type { ProvisionalCharacterHandle } from './createProvisionalCharacter';

export interface AnimationEvents {
  stepTriggered: boolean;
}

/**
 * Procedural hierarchical joint animator for the provisional scholar character.
 * Smoothly blends between idle, walk, run, jump, fall, and land poses using exponential damping.
 */
export class CharacterAnimationController {
  private gaitPhase = 0;
  private prevSinPhase = 0;
  private landSquash = 0;
  private elapsed = 0;

  public triggerLandSquash(impactSpeed: number): void {
    this.landSquash = Math.min(0.2, impactSpeed * 0.015);
  }

  public update(
    char: ProvisionalCharacterHandle,
    state: CharacterSimulationState,
    dt: number,
    outEvents: AnimationEvents
  ): void {
    outEvents.stepTriggered = false;
    this.elapsed += dt;

    if (this.landSquash > 0) {
      this.landSquash = Math.max(0, this.landSquash - dt * 1.1);
    }

    const blend = 1 - Math.exp(-14 * dt);

    // Target joint poses
    let targetTorsoY = 0.8;
    let targetTorsoPitch = 0;
    let targetTorsoRoll = 0;
    let targetHeadPitch = 0;
    let targetHeadYaw = 0;
    let targetLeftLegPitch = 0;
    let targetRightLegPitch = 0;
    let targetLeftArmPitch = 0;
    let targetRightArmPitch = -0.12;
    let targetLeftArmRoll = -0.08;
    let targetRightArmRoll = 0.08;

    const loco = state.locomotion;

    if (loco === 'walk' || loco === 'run') {
      const isRun = loco === 'run';
      const freq = isRun ? 11.4 : 7.6;
      const speedNorm = Math.min(1.25, state.speed / (isRun ? 8.0 : 4.8));
      this.gaitPhase += dt * freq * (0.65 + 0.35 * speedNorm);

      const swing = Math.sin(this.gaitPhase);
      const bounce = Math.abs(Math.cos(this.gaitPhase));

      // Trigger subtle footstep event on zero-crossings
      if ((this.prevSinPhase < 0 && swing >= 0) || (this.prevSinPhase > 0 && swing <= 0)) {
        outEvents.stepTriggered = true;
      }
      this.prevSinPhase = swing;

      const legAmp = (isRun ? 0.82 : 0.52) * Math.min(1.1, speedNorm);
      const armAmp = (isRun ? 0.72 : 0.42) * Math.min(1.1, speedNorm);

      targetLeftLegPitch = swing * legAmp;
      targetRightLegPitch = -swing * legAmp;

      // Opposite arm swing (right arm holds lantern, slightly damped)
      targetLeftArmPitch = -swing * armAmp;
      targetRightArmPitch = swing * armAmp * 0.65 - (isRun ? 0.28 : 0.16);

      targetTorsoY = 0.8 + bounce * (isRun ? 0.065 : 0.036) - this.landSquash * 0.45;
      targetTorsoPitch = isRun ? 0.22 : 0.09;
      targetTorsoRoll = swing * (isRun ? 0.05 : 0.025);
      targetHeadPitch = -targetTorsoPitch * 0.6;
      targetLeftArmRoll = isRun ? -0.18 : -0.11;
      targetRightArmRoll = isRun ? 0.18 : 0.11;
    } else if (loco === 'jump') {
      targetTorsoY = 0.84;
      targetTorsoPitch = 0.12;
      targetLeftLegPitch = -0.45;
      targetRightLegPitch = 0.36;
      targetLeftArmPitch = -0.68;
      targetRightArmPitch = -0.52;
      targetLeftArmRoll = -0.26;
      targetRightArmRoll = 0.26;
      targetHeadPitch = -0.08;
    } else if (loco === 'fall') {
      targetTorsoY = 0.82;
      targetTorsoPitch = 0.06;
      targetLeftLegPitch = 0.22;
      targetRightLegPitch = -0.18;
      targetLeftArmPitch = -0.35;
      targetRightArmPitch = -0.35;
      targetLeftArmRoll = -0.42;
      targetRightArmRoll = 0.42;
      targetHeadPitch = 0.12;
    } else if (loco === 'land') {
      targetTorsoY = 0.8 - Math.max(0.08, this.landSquash);
      targetTorsoPitch = 0.18;
      targetLeftLegPitch = -0.18;
      targetRightLegPitch = 0.14;
      targetLeftArmPitch = 0.2;
      targetRightArmPitch = 0.08;
      targetLeftArmRoll = -0.16;
      targetRightArmRoll = 0.16;
    } else {
      // Idle breathing & subtle alert look
      const breath = Math.sin(this.elapsed * 2.1);
      targetTorsoY = 0.8 + breath * 0.014 - this.landSquash;
      targetHeadYaw = Math.sin(this.elapsed * 0.75) * 0.08;
      targetHeadPitch = Math.sin(this.elapsed * 1.1) * 0.025;
      targetLeftArmRoll = -0.08 - breath * 0.015;
      targetRightArmRoll = 0.08 + breath * 0.015;
      targetRightArmPitch = -0.14 + Math.sin(this.elapsed * 1.6) * 0.03;
    }

    // Smoothly damp all joints
    char.torsoPivot.position.y += (targetTorsoY - char.torsoPivot.position.y) * blend;
    char.torsoPivot.rotation.x += (targetTorsoPitch - char.torsoPivot.rotation.x) * blend;
    char.torsoPivot.rotation.z += (targetTorsoRoll - char.torsoPivot.rotation.z) * blend;

    char.headPivot.rotation.x += (targetHeadPitch - char.headPivot.rotation.x) * blend;
    char.headPivot.rotation.y += (targetHeadYaw - char.headPivot.rotation.y) * blend;

    char.leftLegPivot.rotation.x += (targetLeftLegPitch - char.leftLegPivot.rotation.x) * blend;
    char.rightLegPivot.rotation.x += (targetRightLegPitch - char.rightLegPivot.rotation.x) * blend;

    char.leftArmPivot.rotation.x += (targetLeftArmPitch - char.leftArmPivot.rotation.x) * blend;
    char.rightArmPivot.rotation.x += (targetRightArmPitch - char.rightArmPivot.rotation.x) * blend;
    char.leftArmPivot.rotation.z += (targetLeftArmRoll - char.leftArmPivot.rotation.z) * blend;
    char.rightArmPivot.rotation.z += (targetRightArmRoll - char.rightArmPivot.rotation.z) * blend;

    // Lantern crystal continuous gentle spin
    char.lanternCrystal.rotation.y = this.elapsed * 1.4;
    char.lanternFrame.rotation.y = -this.elapsed * 0.6;
  }
}
