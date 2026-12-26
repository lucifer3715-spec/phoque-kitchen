// 以原画的书脊为轴。每页的两角、纸边弧度和透视分别匹配竖屏与横屏。
const bindings = {
  tall: { origin: [60,1190], hinge: [154,45,207,164], left: [48,42,90,157], right: [254,23,314,144] },
  wide: { origin: [120,600], hinge: [156,41,199,161], left: [48,34,83,152], right: [263,23,318,141] }
};

// 沿餐具外缘取出已有菜品插画，不把桌面和配料带进纸页。
const dishes = {
  stew: "M19 67C43 9 134 12 155 59Q181 48 181 72Q181 89 161 98L153 132C143 171 48 173 33 139L26 111Q1 111 1 85Q1 67 19 67ZM16 78Q5 92 23 101L19 78ZM161 68L162 87Q181 69 161 68Z",
  fish: "M4 95C1 15 141 3 169 56L179 51L176 80C196 154 48 182 11 115L6 115Z",
  chicken: "M2 93C1 7 178 3 180 92C183 184 4 191 2 93Z",
  soup: "M20 69C37 12 137 10 160 61Q179 58 181 77Q182 93 160 101Q153 145 93 147Q36 150 21 110Q0 103 1 87Q1 71 20 69Z"
};

function pageArt(binding, right, key, image) {
  const page = document.createElement("canvas");
  page.width = 350;
  page.height = 180;
  const ctx = page.getContext("2d");
  const [x,y,bx,by] = binding.hinge;
  const [a,b,c,d] = right ? binding.right : binding.left;
  const side = right ? 1 : -1;
  const bend = right ? 9 : 13;
  const leaf = new Path2D();
  leaf.moveTo(x,y);
  leaf.bezierCurveTo(x+side*26,y-24,a-side*36,b-bend/3,a,b);
  leaf.lineTo(c,d);
  leaf.bezierCurveTo(c-side*38,d-bend/4,bx+side*32,by-28,bx,by);
  leaf.closePath();
  const midX = (x+bx)/2, midY = (y+by)/2;
  const paper = ctx.createLinearGradient(midX,midY,midX+side*92,midY-35*side);
  for (const [p,color] of [[0,"#bf7843"],[.094,"#f6ca89"],[.37,"#ffe8b2"],[.78,"#fff0bf"],[1,"#ffdd99"]]) {
    paper.addColorStop(p,color);
  }
  ctx.fillStyle = paper;
  ctx.fill(leaf);
  ctx.clip(leaf);
  // 双页共用暖色墨水，保留纸边的角花、金线和短笺。
  ctx.lineWidth = 1.2;
  ctx.strokeStyle = "#d9934a";
  ctx.beginPath();
  ctx.moveTo(x+side*9,y+1);
  ctx.bezierCurveTo(x+side*29,y-16,a-side*38,b+3,a-side*8,b+7);
  ctx.lineTo(c-side*8,d-8);
  ctx.bezierCurveTo(c-side*38,d-10,bx+side*34,by-30,bx+side*9,by-11);
  ctx.stroke();
  ctx.fillStyle = "#b74217";
  for (const [u,v] of [[a-5*side,b+9],[c-11*side,d-10]]) {
    ctx.fillRect(u-2,v-2,4,4);
    ctx.fillRect(u-8*side-1,v-1,2,2);
  }
  const cx = (x+bx+a+c)/4, cy = (y+by+b+d)/4 - 7;
  ctx.translate(cx,cy);
  ctx.transform(1,right ? -.035 : -.08,.23,1,0,0);
  ctx.strokeStyle = "#c17b3eae";
  ctx.setLineDash([9,2,16,3,5,2,12,4,10,1]);
  for (const row of [-37, 36, 41]) {
    ctx.beginPath();
    ctx.moveTo(-32,row);
    ctx.quadraticCurveTo(0,row-6, row === 41 ? 18 : 32,row);
    ctx.stroke();
  }
  if (!image.naturalWidth) return page;
  ctx.setLineDash([]);
  ctx.scale(.49,.47);
  ctx.translate(-91,-94);
  const rim = new Path2D(dishes[key]);
  ctx.fillStyle = "#9f501f";
  ctx.shadowColor = "#85310d87";
  ctx.shadowOffsetY = 3;
  ctx.shadowBlur = 3;
  ctx.fill(rim, "evenodd");
  ctx.shadowColor = "transparent";
  ctx.lineWidth = 4;
  ctx.strokeStyle = "#8b3c1c";
  ctx.stroke(rim);
  ctx.clip(rim, "evenodd");
  ctx.drawImage(image,0,0,182,182);
  return page;
}

export function createCookbook(repaint) {
  const pictures = {};
  const pages = new Map();
  for (const key of Object.keys(dishes)) {
    const art = new Image();
    pictures[key] = art;
    art.onload = () => {
      pages.delete(key);
      repaint();
    };
    art.src = new URL("../icons/cabin/dish-" + key + ".webp", import.meta.url).href;
  }
  return function drawBook(ctx, screen, progress) {
    const binding = bindings[screen];
    const page = (key, right) => {
      if (pages.get(key)?.binding !== binding) {
        pages.set(key, { binding, canvas: pageArt(binding, right, key, pictures[key]) });
      }
      ctx.drawImage(pages.get(key).canvas,0,0);
    };
    ctx.save();
    ctx.translate(...binding.origin);
    page("stew", false);
    page(progress ? "soup" : "fish", true);
    if (progress) {
      const [x,y,bx,by] = binding.hinge;
      const shear = (bx-x)/(by-y);
      const angle = progress * Math.PI;
      const lift = Math.sin(angle);
      const front = progress < .5;
      // 在书脊坐标系里转动纸张，抬高外缘，越过中线后显示纸背。
      ctx.translate(x,y);
      ctx.transform(1,0,shear,1,0,0);
      ctx.transform(Math.abs(Math.cos(angle)), (front ? -1 : 1)*lift*.73, 0,1,0,0);
      ctx.transform(1,0,-shear,1,0,0);
      ctx.translate(-x,-y);
      ctx.shadowOffsetY = lift * 12;
      ctx.shadowBlur = lift * 8;
      ctx.shadowColor = "#5c2309aa";
      page(front ? "fish" : "chicken", front);
    }
    ctx.restore();
  };
}
