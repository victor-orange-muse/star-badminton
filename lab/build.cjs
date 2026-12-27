// Run from the repository root: node lab/build.cjs ../HumanMotionLab03.html
const fs=require("node:fs"),path=require("node:path");
const dst=path.resolve(process.argv[2]||"../HumanMotionLab03.html");
if(!/\.html$/i.test(dst)||path.basename(dst).toLowerCase()==="index.html")
  throw Error("Use a separate HTML file for the lab");
const read=n=>fs.readFileSync(path.join(__dirname,n),"utf8");
const js=require("esbuild").buildSync({
  entryPoints:[path.join(__dirname,"app.js")],bundle:true,write:false,
  platform:"browser",format:"iife",target:"es2020",legalComments:"inline"
}).outputFiles[0].text;
const html=read("page.html").replace("/*CSS*/",()=>read("style.css"))
  .replace("/*THREE*/",()=>read("../src/vendor/three.iife.js"))
  .replace("/*APP*/",()=>js.replace(/<\/script/gi,"<\\/script"));
fs.writeFileSync(dst,html);
console.log(dst,Buffer.byteLength(html));