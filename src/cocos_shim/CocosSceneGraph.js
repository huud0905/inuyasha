export class CocosNode {
  constructor(display = new PIXI.Container(), anchor = {x: .5, y: .5}) {
    this.view = display; this.anchor = anchor; this.x = 0; this.y = 0; this.width = 0; this.height = 0;
    this.children = []; this.actions = new Set(); this.timers = new Map();
  }
  setPosition(x,y) { if (typeof x === 'object') ({x,y} = x); this.x = x; this.y = y; this.view.position.set(x,-y); }
  getPosition() { return {x:this.x,y:this.y}; }
  getPositionX() { return this.x; } getPositionY() { return this.y; }
  setAnchorPoint(x,y) { if (typeof x === 'object') ({x,y}=x); this.anchor={x,y}; if(this.view.anchor) this.view.anchor.set(x,1-y); }
  setContentSize(w,h) { if(typeof w === 'object') {h=w.height; w=w.width;} this.width=w; this.height=h; }
  getContentSize() { return {width:this.width,height:this.height}; }
  setScale(x,y=x) { this.view.scale.set(x,y); }
  setRotation(r) { this.view.angle=-r; }
  setVisible(v) { this.view.visible=!!v; }
  setOpacity(o) { this.view.alpha=o/255; }
  addChild(child,z=0,tag) { child.parent=this; child.tag=tag; child.view.zIndex=z; this.children.push(child); this.view.sortableChildren=true; this.view.addChild(child.view); }
  removeChild(child) { this.children=this.children.filter(c=>c!==child); if(child.view.parent===this.view) this.view.removeChild(child.view); child.parent=null; }
  removeFromParent() { if(this.parent) this.parent.removeChild(this); }
  removeAllChildren() { for(const child of [...this.children]) this.removeChild(child); }
  schedule(fn,interval=0) { this.unschedule(fn); const id=setInterval(()=>fn(interval),Math.max(16,interval*1000)); this.timers.set(fn,id); }
  scheduleUpdate() { if(typeof this.update==='function') this.schedule(this.update.bind(this),1/60); }
  unschedule(fn) { clearInterval(this.timers.get(fn)); this.timers.delete(fn); }
  runAction(action) { const token={cancelled:false}; this.actions.add(token); action(this,token).finally(()=>this.actions.delete(token)); return token; }
  stopAllActions() { for(const t of this.actions) t.cancelled=true; this.actions.clear(); }
}
export class Scene extends CocosNode { constructor(){ super(new PIXI.Container(),{x:0,y:0}); } }
export class Layer extends Scene {}
export class Sprite extends CocosNode { constructor(path) { super(new PIXI.Sprite(path ? PIXI.Texture.from(path) : PIXI.Texture.EMPTY)); this.view.anchor.set(.5,.5); } }
export class Label extends CocosNode { constructor(text='',font='Arial',size=20){super(new PIXI.Text(text,{fontFamily:font,fontSize:size,fill:0xffffff})); this.view.anchor.set(.5,.5); } setString(s){this.view.text=String(s);} getString(){return this.view.text;} }
export class Director {
 constructor(app){this.app=app; this.scene=null; this.root=new PIXI.Container(); this.root.y=640; app.stage.addChild(this.root);}
 runWithScene(scene){this.replaceScene(scene);} replaceScene(scene){this.root.removeChildren(); this.scene=scene; this.root.addChild(scene.view);} getRunningScene(){return this.scene;} getWinSize(){return {width:1136,height:640};} getVisibleSize(){return this.getWinSize();}
}
const wait = ms => new Promise(r=>setTimeout(r,ms));
const tween = (duration,apply) => async (node,token) => { const start=performance.now(); do { const t=Math.min(1,(performance.now()-start)/(duration*1000 || 1)); apply(node,t); if(t===1) break; await wait(16); } while(!token.cancelled); };
export const Actions = {
 MoveTo:(seconds,p)=>async(n,t)=>{const x=n.x,y=n.y; await tween(seconds,(v,k)=>v.setPosition(x+(p.x-x)*k,y+(p.y-y)*k))(n,t);},
 ScaleTo:(seconds,s)=>async(n,t)=>{const x=n.view.scale.x,y=n.view.scale.y; await tween(seconds,(v,k)=>v.setScale(x+(s-x)*k,y+(s-y)*k))(n,t);},
 FadeIn:seconds=>async(n,t)=>{const a=n.view.alpha; await tween(seconds,(v,k)=>v.setOpacity((a+(1-a)*k)*255))(n,t);},
 FadeOut:seconds=>async(n,t)=>{const a=n.view.alpha; await tween(seconds,(v,k)=>v.setOpacity(a*(1-k)*255))(n,t);},
 DelayTime:seconds=>async()=>wait(seconds*1000), CallFunc:fn=>async()=>fn(),
 Sequence:(...actions)=>async(n,t)=>{for(const action of actions){if(t.cancelled) break; await action(n,t);}},
 RepeatForever:action=>async(n,t)=>{while(!t.cancelled){await action(n,t); await wait(0);}}
};
