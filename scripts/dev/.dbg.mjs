import { chromium } from '/home/user/internets-game/node_modules/playwright/index.mjs';
const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--enable-unsafe-webgpu','--enable-features=Vulkan','--use-angle=vulkan','--use-vulkan=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
await p.addInitScript(() => {
  const orig = GPUAdapter.prototype.requestDevice;
  GPUAdapter.prototype.requestDevice = async function (desc) {
    console.log('requestDevice', JSON.stringify(desc?.requiredLimits ?? {}), (desc?.requiredFeatures ?? []).join(','));
    const d = await orig.call(this, desc);
    d.lost.then((i) => console.log('LOST reason=' + i.reason + ' msg=' + i.message));
    d.addEventListener('uncapturederror', (e) => console.log('GPUERR ' + e.error.message.slice(0, 600)));
    return d;
  };
});
p.on('console', (m) => console.log(m.text().slice(0, 800)));
await p.goto(process.argv[2] ?? 'http://localhost:4173/');
await p.waitForTimeout(15000);
await b.close();
