// 開場前的準備。先編開場那個場景的著色器，編好就開場；其餘的在背景一格送一個，
// 編完再趁畫面靜止時各畫一次，捲到的時候才不會卡。
import * as THREE from 'three';

export function createWarmer(renderer) {
  const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
  const frame = () => new Promise((r) => { requestAnimationFrame(r); });
  /** 一件工作：[要畫進哪裡, 東西, 鏡頭, 會用在哪個場景] */
  const send = ([target, thing, camera, into = null]) => {
    const before = renderer.getRenderTarget();
    renderer.setRenderTarget(target);
    renderer.compile(thing, camera, into);
    renderer.setRenderTarget(before);
  };
  return {
    /** 馬上全部送出去 */
    send(jobs) { jobs.forEach(send); },
    /** 一格送一個，不擋住正在播的畫面 */
    async trickle(jobs) {
      const seen = new Set();
      for (const [target, thing, camera, into = thing] of jobs) {
        const meshes = [];
        thing.traverse((o) => { if (o.material) meshes.push(o); });
        for (const o of meshes) {
          const id = [o.material.uuid, into.uuid, !!o.isInstancedMesh].join();
          if (seen.has(id)) continue;
          seen.add(id);
          await frame();
          send([target, o, camera, into]);
        }
      }
    },
    /** 影子用的著色器是引擎自己建的，這裡先編同樣的一份 */
    shadows(target, camera, into) {
      const thing = new THREE.Group();
      const shape = new THREE.PlaneGeometry(1, 1);
      const back = new THREE.MeshDepthMaterial({ side: THREE.BackSide });
      thing.add(new THREE.Mesh(shape, back), new THREE.InstancedMesh(shape, back, 1), new THREE.Mesh(shape, new THREE.MeshDepthMaterial({ side: THREE.DoubleSide })));
      return [target, thing, camera, into];
    },
    /** 每個著色器第一次使用都要停一下，趁空檔一個一個先用過 */
    async touch(calm) {
      for (const p of [...renderer.info.programs]) {
        await calm();
        p.getUniforms();
      }
    },
    /** 等到目前送出去的都編好。最多等 limit 毫秒，之後就讓瀏覽器自己排隊 */
    async ready(limit = 20000) {
      const programs = [...renderer.info.programs];
      const end = performance.now() + limit;
      while (performance.now() < end && programs.some((p) => !p.isReady())) await wait(8);
    },
  };
}
