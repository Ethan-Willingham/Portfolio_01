// Run with Node, playwright-core and CHROME pointing at a Chromium executable.
// Render the actual wall pass without foreground terrain, as if every adjacent
// tile had been mined. Use a transparent canvas to measure its coverage.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {chromium} = require('playwright-core');

async function main() {
  const browser = await chromium.launch({executablePath:process.env.CHROME, headless:true});
  try {
    const page = await browser.newPage();
    const source = ['115-hollows','116-deep-shell','118-valley-art','119-rock-art','348-sky-slimes']
      .map(file => fs.readFileSync(path.join(__dirname,'../js/sluice',file+'.js'),'utf8')).join('\n');
    await page.addScriptTag({content:`
      var TILE=32, DECK_CENTER_COL=319, SKY_ROWS=4, PLAYER_W=22, PLAYER_H=26;
      var player={x:0,y:0}, cam={}, screenW=1024, screenH=640;
      var ctx=document.createElement('canvas').getContext('2d',{willReadFrequently:true});
      ctx.canvas.width=screenW; ctx.canvas.height=screenH;
      var valley={cache:new Map()};
    `+source});
    const checked = await page.evaluate(() => {
      const samples=[];
      for (const seed of [1,1345746,383201]) {
        hollowsLayout(seed);
        for (const s of hollowsSites) {
          s.open=true;
          cam.x=(s.c-s.w)*TILE-96;
          cam.y=s.crown*TILE-96;
          ctx.setTransform(1,0,0,1,-cam.x,-cam.y);
          ctx.clearRect(cam.x,cam.y,screenW,screenH);
          hollowsBackground();
          const pixels=ctx.getImageData(0,0,screenW,screenH).data;
          const alpha=(x,y)=>pixels[4*((y+96)*screenW+x+96)+3];
          const width=s.top.length*TILE;
          // Probe the centre of each exposed flank, roof and deepest pool.
          for (const k of [0,s.top.length-1]) {
            const y=(s.bottom[k]+s.top[k]-2*s.crown)*TILE/2;
            const x=k?width:0, dir=k?1:-1;
            samples.push([s.name,alpha(x,y),alpha(x+dir*32,y),alpha(x+dir*68,y)]);
          }
          const bed=Math.max(...s.bottom), x=(s.bottom.indexOf(bed)+.5)*TILE;
          const y=(bed-s.crown)*TILE;
          samples.push([s.name,alpha(x,y),alpha(x,y+32),alpha(x,y+68)]);
          samples.push([s.name,alpha(width/2,0),alpha(width/2,-32),alpha(width/2,-68)]);
          const cached=s.wall;
          cam.x+=.5;
          hollowsBackground();
          if (s.wall!==cached) throw Error('Camera motion rebuilt '+s.name);
          s.open=false;
        }
      }
      return samples;
    });
    for (const [name,edge,half,outside] of checked) {
      assert.ok(edge>=245 && half>25 && half<230 && outside<5,
        name+' edge, halfway, outside: '+[edge,half,outside]);
    }
    console.log('PASS',checked.length,'chamber edges across three seeds and six landmarks.');
    await page.evaluate(() => {
      // Approach each roof from four tiles above. Measure the two passes
      // separately so a bright vein cannot hide a missing approach cue.
      window.lightArr=new Uint8Array(1);
      function coverage(draw,s,solid=true,lit=true) {
        window.tileAt=()=>solid ? {type:'stone'} : null;
        window.litRingHit=()=>lit;
        ctx.clearRect(cam.x,cam.y,screenW,screenH);
        ctx.save();
        draw(ctx,s);
        ctx.restore();
        const data=ctx.getImageData(0,0,screenW,screenH).data;
        let alpha=0;
        for (let i=3;i<data.length;i+=4) alpha+=data[i];
        return alpha;
      }
      hollowsLayout(1);
      if (hollowsSites.length!==6) throw Error('Expected six mineral trails');
      for (const s of hollowsSites) {
        const x=s.entryX, y=(s.crown-4)*TILE;
        player.x=x-PLAYER_W/2; player.y=y-PLAYER_H/2;
        cam.x=x-screenW/2; cam.y=y-screenH/2;
        ctx.setTransform(1,0,0,1,-cam.x,-cam.y);
        const bright=coverage(hollowVein,s);
        if (!bright || !coverage(hollowSeamLight,s)) throw Error(s.name+' missing trail or approach light');
        for (const draw of [hollowVein,hollowSeamLight]) {
          if (coverage(draw,s,false) || coverage(draw,s,true,false))
            throw Error(s.name+' '+draw.name+' painted missing or dark rock');
        }
        hollowTime=0.73;
        if (coverage(hollowVein,s)===bright) throw Error(s.name+' static trail');
        window.SluiceOptions={lowFlash:true};
        const steady=coverage(hollowVein,s);
        hollowTime=0;
        if (coverage(hollowVein,s)!==steady) throw Error(s.name+' moving glints in low flash mode');
        delete window.SluiceOptions;
        s.open=true;
        if (coverage(hollowSeamLight,s)) throw Error(s.name+' approach light after opening');
        s.open=false;
        s.found=true;
        if (coverage(hollowSeamLight,s)) throw Error(s.name+' approach light after collection');
        const dim=coverage(hollowVein,s);
        if (!(dim>0 && dim<bright)) throw Error(s.name+' trail should dim after collection');
      }
    });
    console.log('PASS mineral trails and approach lights at all six landmarks.');
    await page.evaluate(() => {
      const b={tiles:new Map()};
      const alpha=(sheet,x,y)=>sheet.getContext('2d').getImageData(x,y,1,1).data[3];
      const left=(shellLeft+20)*TILE, u=Math.floor(left/512), v=30;
      const rim=belowTextureCell(b,u,v), next=belowTextureCell(b,u+1,v);
      const x=left-u*512;
      if (alpha(rim,x,200)>2 || alpha(rim,x+112,200)<20 || alpha(rim,x+112,200)>235 ||
          alpha(rim,511,200)!==255 || alpha(next,0,200)!==255)
        throw Error('Only the outside of the buried shell should fade');
      const sheet=valleyPrint(99,512,256,g=>g.fillRect(-256,-256,512,256),96);
      if (alpha(sheet,0,128)>2 || alpha(sheet,256,0)>2 ||
          alpha(sheet,511,128)>2 || alpha(sheet,256,255)>2 || alpha(sheet,256,128)!==255)
        throw Error('Deep print exposes its rectangle or loses its centre');
    });
    console.log('PASS shell rim, internal tile joins and deep print coverage.');
  } finally { await browser.close(); }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
