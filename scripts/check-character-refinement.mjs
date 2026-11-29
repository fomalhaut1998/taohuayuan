import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { makeHead, makePeopleParts } from '../src/character-parts.js';
import { createPeople } from '../src/world/people.js';
import { createAvatar } from '../src/player/avatar.js';
import { createCommunityActors } from '../src/systems/community-actors.js';

const world = JSON.parse(fs.readFileSync(new URL('../src/data/world.json', import.meta.url), 'utf8'));
const cfg = world.people;
const failures = [];
function check(name, run) { try { run(); } catch (error) { failures.push(name + ': ' + error.message); } }
const colorEqual = (a, i, c) => Math.abs(a.getX(i) - c.r) < 1e-6 && Math.abs(a.getY(i) - c.g) < 1e-6 && Math.abs(a.getZ(i) - c.b) < 1e-6;
const headTriangles = {};
for (const role of ['adult', 'female', 'elder', 'child']) {
  const g = makeHead(cfg, role), pos = g.attributes.position, colors = g.attributes.color;
  const skin = new THREE.Color(cfg.skin), eye = new THREE.Color(cfg.eye);
  const skinPositions = [], eyes = [];
  for (let i = 0; i < pos.count; i += 3) {
    if (colorEqual(colors, i, skin)) for (let j = 0; j < 3; j++) skinPositions.push(pos.getX(i+j), pos.getY(i+j), pos.getZ(i+j));
  }
  for (let i = 0; i < pos.count; i++) if (colorEqual(colors, i, eye) && pos.getY(i) > -0.01 && pos.getY(i) < 0.025) eyes.push(new THREE.Vector3().fromBufferAttribute(pos, i));
  check(role + ' thin eyes', () => {
    assert(eyes.length > 0);
    assert(Math.max(...eyes.map(v => v.y)) - Math.min(...eyes.map(v => v.y)) <= 0.012, 'eyes must read as thin ink strokes, not protruding eyeballs');
  });
  const skinGeo = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(skinPositions, 3));
  const skinMesh = new THREE.Mesh(skinGeo, new THREE.MeshBasicMaterial({side: THREE.DoubleSide}));
  const ray = new THREE.Raycaster();
  check(role + ' conforming eyes', () => {
    for (const point of eyes) {
      ray.set(new THREE.Vector3(point.x, point.y, 1), new THREE.Vector3(0, 0, -1));
      const hit = ray.intersectObject(skinMesh)[0];
      assert(hit, 'eye needs supporting cheek surface');
      const offset = point.z - hit.point.z;
      assert(offset >= 0.0001 && offset <= 0.003, 'eye must stay just above face: ' + offset);
    }
  });
  check(role + ' merged nose', () => {
    const front = skinPositions.filter((_, i) => i % 3 === 2);
    assert(Math.max(...front) < 0.112, 'nose must blend into face without cone spike');
  });
  headTriangles[role] = pos.count / 3;
  check(role + ' budget', () => assert(pos.count / 3 <= 1100));
  skinGeo.dispose(); skinMesh.material.dispose(); g.dispose();
}
const field = {sample: (x, z) => 0.02 * x - 0.03 * z};
const houses = Array.from({length:4}, (_,i) => ({x:i*8,z:5,doorX:i*8,doorZ:3,rot:0}));
const road = {total:60,at:at => ({x:at,z:0,nx:0,nz:1})};
const people = createPeople(cfg, field, houses, road, [[12,5]], []);
const mesh = name => people.group.getObjectByName('people-' + name);
const matrix = (name, i) => { const m = new THREE.Matrix4(); mesh(name).getMatrixAt(i,m); return m; };
const index = people.list.findIndex(p => p.role === 'walker');
const p = people.list[index];
people.list.forEach(p => {p.encounterReady=Infinity;p.nextPause=Infinity;});
check('stable batches', () => assert.equal(people.group.children.length, 16));
check('head sum equals people count', () => {
  assert.equal(
    mesh('head').count + mesh('female-head').count + mesh('elder-head').count + mesh('child-head').count,
    people.count
  );
});
for (const [name, filter] of [
  ['head', p => p.role !== 'elder' && p.role !== 'child' && !p.female],
  ['female-head', p => p.role !== 'elder' && p.role !== 'child' && !!p.female],
  ['elder-head', p => p.role === 'elder'],
  ['child-head', p => p.role === 'child'],
  ['hat', p => p.hat && p.role !== 'child'],
  ['stool', p => p.mode === 'sit']
]) check(name + ' compact count', () => assert.equal(mesh(name).count, people.list.filter(filter).length, 'hidden heads and hats must not submit zero-scaled instances'));
function checkArms() {
  for (let i = 0; i < people.count; i++) {
    const torso = matrix('torso',i), person = people.list[i];
    for (let side = 0; side < 2; side++) {
      const shoulder = new THREE.Vector3(side ? 0.188 : -0.188, 0.150, 0).applyMatrix4(torso);
      const arm = matrix(side ? 'arm-r' : 'arm-l',i);
      const origin = new THREE.Vector3().setFromMatrixPosition(arm);
      assert(shoulder.distanceTo(origin) < 0.002, 'shoulder must stay attached to leaning robe');
      const wrist = new THREE.Vector3(0,-0.488,0).applyMatrix4(arm);
      const hand = new THREE.Vector3().setFromMatrixPosition(matrix('hand', i*2+side));
      assert(wrist.distanceTo(hand) < 0.045 * person.s, 'hand must overlap sleeve opening without detached wrist');
    }
  }
}
check('attached sleeves and wrists', checkArms);
check('role silhouettes', () => {
  const scales = ['walker','elder','child'].map(role => {
    const i=people.list.findIndex(p => p.role===role), v=new THREE.Vector3().setFromMatrixScale(matrix('torso',i)); return v.x/v.y;
  });
  assert(new Set(scales.map(v => v.toFixed(3))).size===3, 'body width-to-height should distinguish adult, elder and child');
});
let maxFootGap=0, maxSoleLift=0, maxTurn=0, maxKneeFlex=0, maxTorsoTwist=0, maxTorsoRoll=0;
for(let frame=1;frame<=180;frame++) {
  const oldYaw=p.yaw;
  people.update(1/60, frame/60);
  maxTurn=Math.max(maxTurn,Math.abs(Math.atan2(Math.sin(p.yaw-oldYaw),Math.cos(p.yaw-oldYaw))));
  maxKneeFlex=Math.max(maxKneeFlex,p.curKneeL||0,p.curKneeR||0);
  maxTorsoTwist=Math.max(maxTorsoTwist,Math.abs(p.curTorsoTwist||0));
  maxTorsoRoll=Math.max(maxTorsoRoll,Math.abs(p.curTorsoRoll||0));
  let stance=Infinity;
  for(let side=0;side<2;side++) {
    const legEnd = new THREE.Vector3(0,-1,0).applyMatrix4(matrix(side?'leg-r':'leg-l',index));
    const sm=matrix('shoe',index*2+side);
    const ankle=new THREE.Vector3(0,0.052,0).applyMatrix4(sm);
    maxFootGap=Math.max(maxFootGap,legEnd.distanceTo(ankle));
    const sole=new THREE.Vector3(0,-0.012,0).applyMatrix4(sm);
    const lift=sole.y-field.sample(sole.x,sole.z);
    maxSoleLift=Math.max(maxSoleLift,lift); stance=Math.min(stance,lift);
  }
  check('grounded stance '+frame,()=>assert(stance>=-0.002 && stance<0.012,'one foot must contact the sampled terrain'));
}
check('animated sleeves and wrists', checkArms);
check('basket grip', () => {
  people.list.forEach((person,i) => {
    if (!person.basket) return;
    const grip = new THREE.Vector3(0,-0.067,0).applyMatrix4(matrix('basket',person.bi));
    const hand = new THREE.Vector3().setFromMatrixPosition(matrix('hand',i*2));
    assert(grip.distanceTo(hand)<0.012,'basket handle must meet carrying hand');
  });
});
check('compact head mapping', () => {
  const groups = {adult:new Set(),female:new Set(),elder:new Set(),child:new Set(),hat:new Set()};
  for (let i=0;i<people.count;i++) {
    const person=people.list[i],role=person.role==='child'?'child':person.role==='elder'?'elder':person.female?'female':'adult';
    assert(!groups[role].has(person.headIndex),'head indices must be unique inside role');
    groups[role].add(person.headIndex);
    const name=role==='adult'?'head':role+'-head',head=matrix(name,person.headIndex);
    const position=new THREE.Vector3().setFromMatrixPosition(head);
    assert(Math.hypot(position.x-person.x,position.z-person.z)<0.3*person.s,'head must follow its own body');
    assert(new THREE.Vector3().setFromMatrixScale(head).x>0,'compact heads must not contain hidden zero scales');
    if(person.hatIndex>=0){assert(!groups.hat.has(person.hatIndex));groups.hat.add(person.hatIndex);}
  }
});
check('ankle continuity',()=>assert(maxFootGap<0.015,'leg/shoe endpoint gap '+maxFootGap));
check('step height',()=>assert(maxSoleLift<0.11,'steps must not float '+maxSoleLift));
p.at=p.hi-0.0001;p.dir=1;
const oldYaw=p.yaw;people.update(1/60,3.1);
const turn=Math.abs(Math.atan2(Math.sin(p.yaw-oldYaw),Math.cos(p.yaw-oldYaw)));
check('smooth reversal',()=>assert(turn<0.16,'route reversal must not snap by PI: '+turn));
check('seated soles',()=>{
  const i=people.list.findIndex(p=>p.role==='elder');
  for(let side=0;side<2;side++) {
    const sole=new THREE.Vector3(0,-0.012,0).applyMatrix4(matrix('shoe',i*2+side));
    assert(Math.abs(sole.y-field.sample(sole.x,sole.z))<0.012,'seated elder feet must reach terrain');
  }
});
check('stopped gait settles', () => {
  const armBeforeGreet = p.curArmR;
  people.greet(index,p.x+2,p.z+1,10);
  people.update(1/60,3.1+1/60);
  assert(Math.abs(p.curArmR - armBeforeGreet) < 0.25, 'greet arm transition must damp smoothly without single-frame snap');
  for(let frame=2;frame<=120;frame++)people.update(1/60,3.1+frame/60);
  const gait=p.gait,at=p.at;
  const before=matrix('shoe',index*2).elements.slice();
  for(let frame=121;frame<=180;frame++)people.update(1/60,3.1+frame/60);
  assert.equal(p.gait,gait,'greeting must not advance walking phase');
  assert.equal(p.at,at,'greeting must keep route coordinate');
  assert(p.motion<1e-6,'idle must damp the walking blend');
  const after=matrix('shoe',index*2).elements;
  assert(Math.max(...after.map((v,i)=>Math.abs(v-before[i])))<0.001,'idle shoes must settle rather than cycle');
});
check('villager articulation and limb flex buffers', () => {
  assert(maxKneeFlex > 0.05, 'walking villager must flex swing knee: ' + maxKneeFlex);
  assert(maxTorsoTwist > 0.02, 'walking villager must counter-twist torso: ' + maxTorsoTwist);
  assert(maxTorsoRoll > 0.008, 'walking villager must shift lateral weight: ' + maxTorsoRoll);
  for (const name of ['torso', 'trim', 'arm-l', 'arm-r', 'cuff', 'leg-l', 'leg-r']) {
    const attr = mesh(name).geometry.attributes.aLimbFlex;
    assert(attr && attr.isInstancedBufferAttribute, name + ' must carry instanced aLimbFlex attribute');
    assert(Array.from(attr.array).every(Number.isFinite), name + ' aLimbFlex must stay finite');
  }
});
check('avatar articulated joints and transitions', () => {
  const av = createAvatar(world.player.avatar, world.player.walkSpeed);
  assert.equal(av.count, 5, 'avatar must stay strictly 5 draw calls');
  const base = { x: 0, y: 0, z: 0, yaw: 0, vx: 0, vz: 0, vy: 0, sitAmount: 0, bowAmount: 0, jumpPhase: 0, landImpulse: 0 };
  av.update(1/60, 1, base);
  const body = av.group.getObjectByName('player-body');
  assert(Math.abs(body.rotation.y) < 1e-4, 'idle avatar torso twist must stay zero');
  let walkMaxKnee = 0, walkMaxElbow = 0;
  for (let i = 1; i <= 40; i++) {
    av.update(1/60, 1 + i/60, { ...base, vz: world.player.walkSpeed });
    walkMaxKnee = Math.max(walkMaxKnee, av.state.kneeL, av.state.kneeR);
    walkMaxElbow = Math.max(walkMaxElbow, av.state.elbowL, av.state.elbowR);
  }
  assert(walkMaxKnee > 0.35, 'walking avatar must flex knees: ' + walkMaxKnee);
  assert(walkMaxElbow > 0.40, 'walking avatar must flex elbows: ' + walkMaxElbow);
  let sprintMaxKnee = 0, sprintMaxElbow = 0, sprintMaxLegY = 0, maxBodyHipDriftZ = 0;
  const legLNode = av.group.getObjectByName('player-leg-l');
  const legRNode = av.group.getObjectByName('player-leg-r');
  for (let i = 1; i <= 45; i++) {
    av.update(1/60, 2 + i/60, { ...base, vz: world.player.runSpeed });
    av.group.updateMatrixWorld(true);
    sprintMaxKnee = Math.max(sprintMaxKnee, av.state.kneeL, av.state.kneeR);
    sprintMaxElbow = Math.max(sprintMaxElbow, av.state.elbowL, av.state.elbowR);
    sprintMaxLegY = Math.max(sprintMaxLegY, legLNode.position.y, legRNode.position.y);
    const hipW = new THREE.Vector3(0, 0.84, 0).applyMatrix4(body.matrixWorld);
    maxBodyHipDriftZ = Math.max(maxBodyHipDriftZ, Math.abs(hipW.z));
  }
  assert(av.state.sprint > 0.7, 'running speed must ramp sprint blend: ' + av.state.sprint);
  assert(sprintMaxKnee > walkMaxKnee + 0.15, 'sprint must increase knee lift over walk');
  assert(sprintMaxElbow > walkMaxElbow + 0.12, 'sprint must increase elbow drive over walk');
  assert(sprintMaxLegY < 0.875, 'sprint hips must never hoist into robe hem: ' + sprintMaxLegY);
  assert(maxBodyHipDriftZ < 0.015, 'forward lean must pivot at hips without detaching torso from legs: ' + maxBodyHipDriftZ);
  for (let i = 1; i <= 35; i++) av.update(1/60, 3 + i/60, { ...base, sitAmount: 1 });
  assert(av.state.kneeL > 0.85 && av.state.kneeR > 0.85, 'seated avatar must bend both knees');
  for (let i = 1; i <= 25; i++) av.update(1/60, 4 + i/60, { ...base, vz: world.player.walkSpeed, vy: 3.6, airborne: true, jumpPhase: 1 });
  assert(av.state.kneeL > av.state.kneeR + 0.15, 'rising jump must tuck lead knee asymmetrically');
  const frozen = { g: av.state.gait, m: av.state.motion, k: av.state.kneeL, e: av.state.elbowL, h: av.state.headYaw };
  av.update(0, 999, { ...base, vz: world.player.runSpeed });
  assert.equal(av.state.gait, frozen.g, 'dt=0 must freeze gait');
  assert.equal(av.state.motion, frozen.m, 'dt=0 must freeze motion');
  assert.equal(av.state.kneeL, frozen.k, 'dt=0 must freeze knee flex');
  assert.equal(av.state.elbowL, frozen.e, 'dt=0 must freeze elbow flex');
  assert.equal(av.state.headYaw, frozen.h, 'dt=0 must freeze head yaw');
  av.dispose();
});
check('community actor leg posture and IK alignment', () => {
  const cg = new THREE.Group();
  const rig = createCommunityActors(cg, 1);
  const roundMesh = cg.getObjectByName('community-life-round');
  const shoeMesh = cg.getObjectByName('community-life-shoe');
  const m = new THREE.Matrix4();
  const posOf = (mesh, idx) => { mesh.getMatrixAt(idx, m); return new THREE.Vector3().setFromMatrixPosition(m); };
  const samplePose = (pose) => {
    rig.begin();
    rig.actor(0, 0, 0, 0, 1);
    rig.human({ index: 1, female: true }, { left: [-0.22, 0.92, 0.20], right: [0.20, 0.96, 0.24], ...pose });
    rig.finish();
    return {
      kneeL: posOf(roundMesh, 0),
      kneeR: posOf(roundMesh, 1),
      shoeL: posOf(shoeMesh, 0),
      shoeR: posOf(shoeMesh, 1)
    };
  };
  const stand = samplePose({ crouch: 0, lean: 0.04, walk: 0 });
  assert(Math.abs(stand.kneeL.z) < 0.035 && Math.abs(stand.kneeR.z) < 0.035, 'standing community actor knees must stay straight, not bent forward: ' + stand.kneeL.z.toFixed(3));
  assert(Math.abs(stand.shoeL.z) < 0.015 && Math.abs(stand.shoeR.z) < 0.015, 'standing shoes must stay centered under hips: ' + stand.shoeL.z.toFixed(3));
  const soft = samplePose({ crouch: 0.05, lean: 0.06, walk: 0 });
  assert(Math.abs(soft.kneeL.z) < 0.055 && Math.abs(soft.kneeR.z) < 0.055, 'small crouch must remain subtle without deep squat: ' + soft.kneeL.z.toFixed(3));
  const walk = samplePose({ crouch: 0, lean: 0.06, walk: 0.85 });
  assert(walk.shoeR.z > 0.14 && walk.shoeL.z < -0.14, 'walking stride must separate front and rear feet');
  const frontMidZ = walk.shoeR.z * 0.5;
  assert(walk.kneeR.z - frontMidZ < 0.065, 'front stride leg must extend cleanly toward heel strike: ' + (walk.kneeR.z - frontMidZ).toFixed(3));
  const rearMidZ = walk.shoeL.z * 0.5;
  assert(walk.kneeL.z - rearMidZ > 0.035 && walk.kneeL.z - rearMidZ < 0.16, 'rear push-off leg must flex naturally: ' + (walk.kneeL.z - rearMidZ).toFixed(3));
  const sit = samplePose({ crouch: 0.64, lean: 0.08, walk: 0 });
  assert(sit.kneeL.z > 0.24 && sit.shoeL.z > 0.15, 'seated actor must bend knees and advance feet naturally');
  rig.dispose();
});
for(const object of people.group.children) {
  check(object.name+' material',()=>assert(object.isInstancedMesh && object.material.isMeshLambertMaterial));
  for(let i=0;i<object.count;i++) check(object.name+' finite',()=>assert(matrix(object.name.slice(7),i).elements.every(Number.isFinite)));
}
const parts=makePeopleParts(cfg);
const partTriangles=Object.fromEntries(Object.entries(parts).map(([name,g])=>[name,(g.index?.count??g.attributes.position.count)/3]));
for(const g of Object.values(parts)) g.dispose();
const submissions=people.group.children.map(o=>({name:o.name,instances:o.count,triangles:(o.geometry.index?.count??o.geometry.attributes.position.count)/3*o.count}));
const submittedTriangles=submissions.reduce((sum,o)=>sum+o.triangles,0);
check('character submission budget',()=>assert(submittedTriangles<75000,'compact 24-person fixture must stay below 75k submitted triangles'));
const materials=new Set();for(const o of people.group.children){o.geometry.dispose();materials.add(o.material);}for(const m of materials)m.dispose();
console.log(JSON.stringify({headTriangles,partTriangles,drawCalls:people.group.children.length,submittedTriangles,submissions,maxFootGap,maxSoleLift,maxTurn:Math.max(maxTurn,turn),failures:failures.slice(0,12),failureCount:failures.length},null,2));
assert.equal(failures.length,0, 'character refinement contract failed');
