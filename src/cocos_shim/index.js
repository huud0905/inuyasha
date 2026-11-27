import { LuaBridge } from './LuaBridge.js';
import { Director } from './CocosSceneGraph.js';
import { NetworkHook } from './NetworkHook.js';

const output = document.querySelector('#debug-log');
function log(...args) {
  const line = args.map(String).join(' ');
  console.log(line);
  output.textContent += line + '\n';
  output.scrollTop = output.scrollHeight;
}

function renderLuaNode(node, parent) {
  let displayObj = null;
  const cName = node.className || '';

  if (cName.includes('Sprite') || cName.includes('ImageView')) {
    let tex = PIXI.Texture.EMPTY;
    if (node.texture) {
      let p = node.texture;
      if (!p.startsWith('public/') && !p.startsWith('http')) {
        p = 'public/res/' + p.replace(/^\/+/, '');
      }
      try {
        tex = PIXI.Texture.from(p);
      } catch (e) {
        tex = PIXI.Texture.EMPTY;
      }
    }
    const sprite = new PIXI.Sprite(tex);
    sprite.anchor.set(0.5, 0.5);
    displayObj = sprite;
  } else if (cName.includes('Text') || cName.includes('Label')) {
    const textStr = node.text || node.titleText || '';
    const text = new PIXI.Text(textStr, {
      fontFamily: 'system-ui, sans-serif',
      fontSize: 16,
      fill: 0xffffff,
      stroke: 0x000000,
      strokeThickness: 2
    });
    text.anchor.set(0.5, 0.5);
    displayObj = text;
  } else if (cName.includes('Button')) {
    const btn = new PIXI.Container();
    const bw = (node.w > 0) ? node.w : 140;
    const bh = (node.h > 0) ? node.h : 44;
    const bg = new PIXI.Graphics();
    bg.beginFill(0x8b1e1b, 0.95);
    bg.lineStyle(2, 0xf6c85f, 1);
    bg.drawRoundedRect(-bw / 2, -bh / 2, bw, bh, 6);
    bg.endFill();
    btn.addChild(bg);

    const labelText = node.titleText || node.text || '';
    if (labelText) {
      const label = new PIXI.Text(labelText, {
        fontFamily: 'system-ui, sans-serif',
        fontSize: 14,
        fill: 0xffffff,
        fontWeight: 'bold'
      });
      label.anchor.set(0.5, 0.5);
      btn.addChild(label);
    }
    btn.eventMode = 'static';
    btn.cursor = 'pointer';
    btn.on('pointerdown', () => btn.scale.set(0.95));
    btn.on('pointerup', () => btn.scale.set(1.0));
    displayObj = btn;
  } else if (cName.includes('Scale9Sprite')) {
    const s9 = new PIXI.Container();
    const sw = (node.w > 0) ? node.w : 200;
    const sh = (node.h > 0) ? node.h : 40;
    const g = new PIXI.Graphics();
    g.beginFill(0x1a1a24, 0.85);
    g.lineStyle(1.5, 0xd4af37, 0.9);
    g.drawRoundedRect(0, -sh, sw, sh, 5);
    g.endFill();
    s9.addChild(g);
    displayObj = s9;
  } else {
    displayObj = new PIXI.Container();
  }

  displayObj.position.set(node.x, -node.y);
  displayObj.scale.set(node.scaleX, node.scaleY);
  displayObj.angle = -node.rotation;
  displayObj.alpha = node.opacity / 255;
  displayObj.visible = node.visible;

  parent.addChild(displayObj);

  if (node.children && node.children.length > 0) {
    for (const child of node.children) {
      renderLuaNode(child, displayObj);
    }
  }
}

try {
  log('[Boot] Khởi tạo PixiJS WebGL Renderer (1136x640)...');
  const app = new PIXI.Application({
    width: 1136,
    height: 640,
    backgroundColor: 0x14111a,
    antialias: true
  });
  document.querySelector('#canvas-layer').appendChild(app.view);

  const director = new Director(app);
  const network = new NetworkHook();
  const bridge = new LuaBridge({
    log,
    api: { director, network }
  });
  window.inuShim = { app, director, network, bridge };

  log('[Boot] Bắt đầu nạp và thực thi main.lua từ 1.148 file Lua gốc...');
  bridge.runMain();
  log('[Boot] main.lua đã khởi chạy thành công!');

  const sceneTree = bridge.getSceneGraph();
  log(`[Render] Đồng bộ cây Scene Graph (${sceneTree.children ? sceneTree.children.length : 0} nodes cấp 1)...`);
  renderLuaNode(sceneTree, director.root);
  log('[Render] Hoàn tất render màn hình đầu tiên (GameLoginScene)!');

} catch (error) {
  log('[LỖI] Khởi động thất bại:', error.stack || error);
}
