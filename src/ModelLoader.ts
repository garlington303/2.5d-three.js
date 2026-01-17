import * as THREE from 'three';
import { GLTF, GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { MTLLoader } from 'three/examples/jsm/loaders/MTLLoader.js';

/**
 * Load a GLB/GLTF model and return its scene/group.
 * Returns a promise that resolves to a THREE.Group ready to be added to the scene.
 */
export async function loadGLB(url: string): Promise<THREE.Group> {
  return new Promise<THREE.Group>((resolve, reject) => {
    const loader = new GLTFLoader();
    loader.load(
      url,
      (gltf: GLTF) => {
        // Clone the scene to avoid accidental reuse issues
        const group = gltf.scene.clone();
        resolve(group as THREE.Group);
      },
      undefined,
      (err) => reject(err)
    );
  });
}

/**
 * Load an OBJ model with optional MTL material file.
 * Returns a promise that resolves to a THREE.Group ready to be added to the scene.
 */
export async function loadOBJ(objUrl: string, mtlUrl?: string): Promise<THREE.Group> {
  return new Promise<THREE.Group>((resolve, reject) => {
    const objLoader = new OBJLoader();

    const loadModel = (materials?: MTLLoader.MaterialCreator) => {
      if (materials) {
        materials.preload();
        objLoader.setMaterials(materials);
      }

      objLoader.load(
        objUrl,
        (group) => {
          resolve(group as THREE.Group);
        },
        undefined,
        (err) => reject(err)
      );
    };

    if (mtlUrl) {
      const mtlLoader = new MTLLoader();
      // Set the path for texture loading relative to the MTL file
      const mtlPath = mtlUrl.substring(0, mtlUrl.lastIndexOf('/') + 1);
      mtlLoader.setPath(mtlPath);

      const mtlFile = mtlUrl.substring(mtlUrl.lastIndexOf('/') + 1);
      mtlLoader.load(
        mtlFile,
        (materials) => loadModel(materials),
        undefined,
        () => {
          // MTL failed to load, try without materials
          console.warn(`Failed to load MTL: ${mtlUrl}, loading OBJ without materials`);
          loadModel();
        }
      );
    } else {
      loadModel();
    }
  });
}

export default loadGLB;
