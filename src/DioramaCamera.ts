// ============================================================================
// DIORAMA CAMERA - Isometric-style camera for 2.5D games
// ============================================================================
// Provides that tactical RPG / Octopath Traveler camera angle
// Features: smooth follow, zoom, rotation, camera-relative movement vectors
// ============================================================================

import * as THREE from 'three';

export interface DioramaCameraConfig {
  distance: number;      // Distance from target
  height: number;        // Height above ground
  angle: number;         // Rotation around Y axis (radians)
  pitch: number;         // Angle looking down (radians)
  smoothing: number;     // Camera follow smoothing (0-1)
  minDistance: number;   // Zoom limits
  maxDistance: number;
  // Over-the-shoulder (OTS) options
  mode?: 'diorama' | 'ots';
  shoulderOffset?: number; // lateral offset from center (units)
  shoulderSide?: number; // 1 = right, -1 = left
  shoulderHeight?: number; // extra height offset for shoulder camera
}

const DEFAULT_CONFIG: DioramaCameraConfig = {
  // Closer, lower, and side-on by default for a sidescroller-tilt feel
  distance: 12,
  height: 4,
  angle: Math.PI / 2,        // 90 degrees -> side-on (east)
  pitch: Math.PI / 12,       // ~15 degrees down for a subtle tilt
  smoothing: 0.12,
  minDistance: 8,
  maxDistance: 30
  ,
  mode: 'diorama',
  shoulderOffset: 1.2,
  shoulderSide: 1,
  shoulderHeight: 0.6
};

export class DioramaCamera {
  camera: THREE.PerspectiveCamera;
  config: DioramaCameraConfig;
  
  // Target position (what camera looks at)
  targetX = 0;
  targetY = 0;
  targetZ = 0;
  // Optional yaw of the target (radians) used for OTS offset
  targetYaw = 0;
  
  // Current smoothed position
  currentX = 0;
  currentY = 0;
  currentZ = 0;
  // Internal display values used by spring system
  private displayAngle = 0;
  private displayPitch = 0;
  private displayDistance = 0;
  private displayYaw = 0;

  // Velocities for spring integration (position and distance only, angle/pitch are direct)
  private posVelocity = new THREE.Vector3();
  private distanceVelocity = 0;

  // Camera shake
  private shakeTimeLeft = 0;
  private shakeDuration = 0;
  private shakeIntensity = 0;

  constructor(renderer: THREE.WebGLRenderer, config: Partial<DioramaCameraConfig> = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config };
    
    // Create perspective camera
    this.camera = new THREE.PerspectiveCamera(
      40,  // FOV - narrower for a flatter, sidescroller-like look
      renderer.domElement.width / renderer.domElement.height,
      0.1,
      200
    );
    
    // Initial position (initialize display values)
    this.displayAngle = this.config.angle;
    this.displayPitch = this.config.pitch;
    this.displayDistance = this.config.distance;
    this.displayYaw = this.config.angle;
    this.updateCameraPosition(0);
  }

  /**
   * Set the target point the camera follows
   */
  setTarget(x: number, z: number, y?: number, yaw?: number): void {
    this.targetX = x;
    this.targetZ = z;
    if (y !== undefined) this.targetY = y;
    if (yaw !== undefined) this.targetYaw = yaw;
  }

  /**
   * Update camera position with smooth follow
   */
  update(deltaTime: number): void {
    // Smooth follow (target smoothing)
    const smoothing = 1 - Math.pow(1 - this.config.smoothing, deltaTime * 60);
    this.currentX += (this.targetX - this.currentX) * smoothing;
    this.currentY += (this.targetY - this.currentY) * smoothing;
    this.currentZ += (this.targetZ - this.currentZ) * smoothing;

    // If using OTS mode, derive yaw from camera angle so mouse rotation keeps shoulder aligned
    if (this.config.mode === 'ots') {
      this.targetYaw = this.config.angle;
    }
    // Smooth yaw a bit so shoulder transition isn't jarring
    const yawSmoothing = 1 - Math.pow(1 - Math.min(0.2, this.config.smoothing), deltaTime * 60);
    this.displayYaw += (this.targetYaw - this.displayYaw) * yawSmoothing;

    this.updateCameraPosition(deltaTime);
  }

  /**
   * Calculate and apply camera position based on current config
   */
  private updateCameraPosition(deltaTime: number): void {
    // Spring constants for position and distance (angle/pitch are now direct for locked-in feel)
    const posStiffness = 80.0;
    const posDamping = 18.0;
    const distStiff = 30.0;
    const distDamp = 10.0;

    // Keep angle/pitch as configured; yaw is used for OTS offset when enabled
    this.displayAngle = this.config.angle;
    this.displayPitch = this.config.pitch;

    // Distance
    const distDelta = this.config.distance - this.displayDistance;
    const distAccel = distStiff * distDelta - distDamp * this.distanceVelocity;
    this.distanceVelocity += distAccel * deltaTime;
    this.displayDistance += this.distanceVelocity * deltaTime;

    // Calculate desired camera position in orbit around smoothed target
    const distance = this.displayDistance;
    const pitch = this.displayPitch;

    let desiredPos: THREE.Vector3;

    if (this.config.mode === 'ots') {
      // Over-the-shoulder: offset relative to target's facing (use displayYaw)
      const yaw = this.displayYaw;
      const forward = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
      const right = new THREE.Vector3().crossVectors(forward, new THREE.Vector3(0, 1, 0));

      const backward = forward.clone().multiplyScalar(-1);
      const backOffset = backward.multiplyScalar(distance * Math.cos(pitch));
      const upY = this.currentY + Math.sin(pitch) * distance + (this.config.shoulderHeight || 0);
      const shoulder = right.multiplyScalar((this.config.shoulderOffset || 0) * (this.config.shoulderSide || 1));

      desiredPos = new THREE.Vector3(this.currentX, 0, this.currentZ);
      desiredPos.add(backOffset);
      desiredPos.add(shoulder);
      desiredPos.y = upY;
    } else {
      const angle = this.displayAngle;
      const offsetX = Math.sin(angle) * Math.cos(pitch) * distance;
      const offsetZ = Math.cos(angle) * Math.cos(pitch) * distance;
      const offsetY = this.currentY + Math.sin(pitch) * distance + this.config.height;

      desiredPos = new THREE.Vector3(
        this.currentX + offsetX,
        offsetY,
        this.currentZ + offsetZ
      );
    }

    // Spring-integrate camera position towards desiredPos
    const toTarget = new THREE.Vector3().subVectors(desiredPos, this.camera.position);
    const accel = toTarget.multiplyScalar(posStiffness).sub(this.posVelocity.clone().multiplyScalar(posDamping));
    this.posVelocity.addScaledVector(accel, deltaTime);
    this.camera.position.addScaledVector(this.posVelocity, deltaTime);

    // Apply camera shake if active
    if (this.shakeTimeLeft > 0) {
      const t = Math.max(0, Math.min(1, this.shakeTimeLeft / this.shakeDuration));
      const intensity = this.shakeIntensity * (t);
      const jitter = new THREE.Vector3(
        (Math.random() * 2 - 1) * intensity,
        (Math.random() * 2 - 1) * intensity * 0.5,
        (Math.random() * 2 - 1) * intensity
      );
      this.camera.position.add(jitter);
      this.shakeTimeLeft -= deltaTime;
    }

    // Look at target smoothly (use pivot height)
    const lookTarget = new THREE.Vector3(this.currentX, this.currentY, this.currentZ);
    this.camera.lookAt(lookTarget);
  }

  /**
   * Add a short camera shake.
   */
  addShake(intensity: number, duration: number): void {
    this.shakeIntensity = Math.max(this.shakeIntensity, intensity);
    this.shakeDuration = Math.max(this.shakeDuration, duration);
    this.shakeTimeLeft = Math.max(this.shakeTimeLeft, duration);
  }

  /**
   * Zoom in/out
   */
  zoom(amount: number): void {
    this.config.distance = THREE.MathUtils.clamp(
      this.config.distance - amount,
      this.config.minDistance,
      this.config.maxDistance
    );
  }

  /**
   * Rotate camera around target
   */
  rotate(amount: number): void {
    this.config.angle += amount;
  }

  /**
   * Get forward direction relative to camera view (for movement)
   * Returns normalized vector on XZ plane pointing "into" the screen
   */
  getForwardDirection(): THREE.Vector3 {
    const forward = new THREE.Vector3();
    this.camera.getWorldDirection(forward);
    forward.y = 0;
    forward.normalize();
    return forward;
  }

  /**
   * Get right direction relative to camera view (for movement)
   * Returns normalized vector on XZ plane pointing "right" from camera
   */
  getRightDirection(): THREE.Vector3 {
    const forward = this.getForwardDirection();
    const right = new THREE.Vector3();
    right.crossVectors(forward, new THREE.Vector3(0, 1, 0));
    right.normalize();
    return right;
  }

  /**
   * Handle window resize
   */
  resize(width: number, height: number): void {
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  /**
   * Set camera angle preset
   */
  setAnglePreset(preset: 'north' | 'south' | 'east' | 'west' | 'ne' | 'nw' | 'se' | 'sw'): void {
    const angles: { [key: string]: number } = {
      north: 0,
      ne: Math.PI / 4,
      east: Math.PI / 2,
      se: (3 * Math.PI) / 4,
      south: Math.PI,
      sw: (5 * Math.PI) / 4,
      west: (3 * Math.PI) / 2,
      nw: (7 * Math.PI) / 4,
    };
    
    if (angles[preset] !== undefined) {
      this.config.angle = angles[preset];
    }
  }

  /**
   * Set pitch (how far camera looks down)
   */
  setPitch(radians: number): void {
    this.config.pitch = THREE.MathUtils.clamp(radians, 0.1, Math.PI / 2.5);
  }

  /**
   * Get the camera's current configuration
   */
  getConfig(): DioramaCameraConfig {
    return { ...this.config };
  }
}
