import { CocosNode, Sprite, Label, Layer } from './CocosSceneGraph.js';
export class Widget extends CocosNode {
 setTouchEnabled(value){this.view.eventMode=value?'static':'none';}
 addTouchEventListener(cb){this.view.on('pointerdown',()=>cb(this,0)); this.view.on('pointerup',()=>cb(this,2)); this.view.on('pointerupoutside',()=>cb(this,3));}
 addClickEventListener(cb){this.view.eventMode='static'; this.view.on('pointertap',()=>cb(this));}
}
export class Button extends Widget { constructor(normal){super(new PIXI.Container()); this.sprite=new Sprite(normal); this.view.addChild(this.sprite.view); this.label=new Label(); this.view.addChild(this.label.view);} setTitleText(t){this.label.setString(t);} }
export class ImageView extends Widget { constructor(path){super(new PIXI.Sprite(path?PIXI.Texture.from(path):PIXI.Texture.EMPTY));} loadTexture(path){this.view.texture=PIXI.Texture.from(path);} }
export class Text extends Label {}
export class Layout extends Widget {}
export class ScrollView extends Layout { constructor(){super();this.items=[];} pushBackCustomItem(item){this.items.push(item);this.addChild(item);} addItem(item){this.pushBackCustomItem(item);} getItems(){return this.items;} }
export class ListView extends ScrollView {}
export class SpriteFrameCache {
 constructor(){this.frames=new Map();} async addSpriteFrames(path,texturePath){
  const response=await fetch(path); if(!response.ok) throw new Error(`plist ${path}: ${response.status}`);
  const xml=new DOMParser().parseFromString(await response.text(),'application/xml'); if(xml.querySelector('parsererror')) throw new Error(`Invalid plist ${path}`);
  const parse=e=>{if(e.tagName==='dict'){const out={};const c=[...e.children];for(let i=0;i<c.length;i+=2)out[c[i].textContent]=parse(c[i+1]);return out;} if(e.tagName==='array')return [...e.children].map(parse); if(e.tagName==='true')return true;if(e.tagName==='false')return false;if(e.tagName==='integer'||e.tagName==='real')return Number(e.textContent);return e.textContent;};
  const data=parse(xml.documentElement.firstElementChild); const image=texturePath||new URL(data.metadata?.textureFileName||path.split('/').pop().replace(/\.plist$/,'.png'),new URL(path,location.href)).href; const base=PIXI.BaseTexture.from(image);
  for(const [name,frame] of Object.entries(data.frames||{})){const n=String(frame.frame||frame.textureRect).match(/-?\d+/g)?.map(Number); if(!n||n.length<4)continue; this.frames.set(name,new PIXI.Texture(base,new PIXI.Rectangle(...n.slice(0,4)),undefined,undefined,frame.rotated||frame.textureRotated?2:0));}
 } getSpriteFrame(name){return this.frames.get(name);}
}
export class SimpleAudioEngine { playMusic(path,loop=true){this.stopMusic();this.music=new Audio(path);this.music.loop=loop;this.music.play().catch(()=>{});} stopMusic(){if(this.music){this.music.pause();this.music=null;}} playEffect(path){const a=new Audio(path);a.play().catch(()=>{});return a;} }
// The bundled Spine runtime has no verified Pixi renderer; report this explicitly.
export class SkeletonAnimation extends Layer { constructor(skel,atlas,scale=1){super();this.skelPath=skel;this.atlasPath=atlas;this.setScale(scale);console.warn('Spine renderer is not connected:',skel,atlas);} setAnimation(){throw new Error('Spine animation rendering is not implemented');} addAnimation(){throw new Error('Spine animation rendering is not implemented');} setSkin(){throw new Error('Spine skin rendering is not implemented');} }
