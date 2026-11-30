import { createHash } from 'node:crypto';
import { mkdir, writeFile, rename, unlink, readFile } from 'node:fs/promises';
import { join } from 'node:path';
export const REPOSITORY='HajayYang/Daily-Food-Diary';
const prefix=`https://github.com/${REPOSITORY}/releases/download/`;
export function newer(tag,current){const parse=s=>/^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.exec(s)?.slice(1).map(Number);const a=parse(tag),b=parse(current);return Boolean(a&&b&&a.some((n,i)=>n>b[i]&&a.slice(0,i).every((v,j)=>v===b[j])));}
export function releaseAsset(release,name){
  const a=release.assets?.find(a=>a.name===name),expected=`${prefix}${release.tag_name}/${name}`;
  if(!a||a.browser_download_url!==expected)throw Error('Missing or invalid release asset');return expected;
}
async function bytes(response,max){
  if(!response.ok) {
    if(response.status===403||response.status===429)throw Error('更新服务访问受限或请求过于频繁，请稍后重试。');
    throw Error('更新文件暂不可用，可能正在发布，请稍后重试。');
  }
  if(Number(response.headers.get('content-length'))>max)throw Error('Download exceeds size limit');
  const chunks=[];let size=0;
  for await(const chunk of response.body){size+=chunk.byteLength;if(size>max)throw Error('Download exceeds size limit');chunks.push(Buffer.from(chunk));}
  return Buffer.concat(chunks);
}
export class DesktopUpdater {
  constructor({version,directory,fetcher=fetch,verifier,cachePath}){Object.assign(this,{version,directory,fetcher,verifier,cachePath});}
  async check(){
    if(this.busy)throw Error('已有更新操作正在进行，请稍候。');
    this.busy=true;
    this.pending=null;this.downloaded=null;
    try{
      let release;
      try{
        const response=await this.fetcher(`https://api.github.com/repos/${REPOSITORY}/releases/latest`,{
          headers:{Accept:'application/vnd.github+json','Cache-Control':'no-cache'},
          signal:AbortSignal.timeout(20000)
        });
        release=JSON.parse((await bytes(response,1024*1024)).toString());
      }catch(error){
        if(error instanceof SyntaxError)throw Error('更新服务返回了无效数据，请稍后重试。');
        // GitHub's public release redirect remains usable when its API is rate-limited.
        try{
          const latest=await this.fetcher(`https://github.com/${REPOSITORY}/releases/latest`,{signal:AbortSignal.timeout(20000)});
          let finalURL=latest.url;
          if(!finalURL){
            // Electron net.fetch does not populate Response.url; use GitHub's canonical metadata.
            const html=(await bytes(latest,2*1024*1024)).toString();
            const canonical=html.match(/<meta\b[^>]*\bproperty=["']og:url["'][^>]*\bcontent=["']([^"']+)["']/i)?.[1];
            if(!canonical)throw Error('Missing release metadata');
            finalURL=new URL(canonical,'https://github.com').href;
          }else await latest.body?.cancel();
          const location=new URL(finalURL),base=`https://github.com/${REPOSITORY}/releases/tag/`;
          if(!latest.ok||!finalURL.startsWith(base)||location.search||location.hash)throw Error('Invalid release redirect');
          const tag=finalURL.slice(base.length);
          if(!/^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(tag))throw Error('Invalid release version');
          const names=[`Daily-Bites-${tag.slice(1)}-win-x64-setup.exe`,'DESKTOP-SHA256SUMS.txt','DESKTOP-SHA256SUMS.sigstore.json'];
          release={tag_name:tag,assets:names.map(name=>({name,browser_download_url:`${prefix}${tag}/${name}`}))};
        }catch{
          if(error.message.startsWith('更新'))throw error;
          throw Error('无法连接 GitHub 更新服务，请检查网络后重试。',{cause:error});
        }
      }
      if(!release||typeof release!=='object'||!/^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(release.tag_name)||!Array.isArray(release.assets))
        throw Error('更新服务返回了无效数据，请稍后重试。');
      if(release.draft||release.prerelease)throw Error('正式更新版本暂不可用，请稍后重试。');
      if(!newer(release.tag_name,this.version))return {available:false,version:this.version};
      const tag=release.tag_name;
      const filename=`Daily-Bites-${tag.slice(1)}-win-x64-setup.exe`;
      let manifest,bundle,url;
      try{
        url=releaseAsset(release,filename);
        manifest=await bytes(await this.fetcher(releaseAsset(release,'DESKTOP-SHA256SUMS.txt'),{signal:AbortSignal.timeout(20000)}),16384);
        bundle=JSON.parse((await bytes(await this.fetcher(releaseAsset(release,'DESKTOP-SHA256SUMS.sigstore.json'),{signal:AbortSignal.timeout(20000)}),1024*1024)).toString());
      }catch(error){
        if(error.message==='Missing or invalid release asset')throw Error('新版安装包或校验文件尚未就绪，请稍后重试。',{cause:error});
        if(error.message.startsWith('更新'))throw error;
        throw Error('无法获取更新校验文件，请检查网络后重试。',{cause:error});
      }
      const options={certificateIssuer:'https://token.actions.githubusercontent.com',certificateIdentityURI:`https://github.com/${REPOSITORY}/.github/workflows/desktop-release.yml@refs/tags/${tag}`,tufCachePath:this.cachePath,timeout:10000,retry:1};
      try{
        if(this.verifier)await this.verifier(bundle,manifest,options);
        else{const {verify}=await import('sigstore');await verify(bundle,manifest,options);}
      }catch(error){
        throw Error('更新签名校验未通过，请检查网络及系统时间后重试。',{cause:error});
      }
      const match=new RegExp(`^([a-f0-9]{64})  ${filename.replaceAll('.','\\.')}\\n$`).exec(manifest.toString());
      if(!match)throw Error('Invalid signed desktop manifest');
      this.pending={version:tag.slice(1),filename,hash:match[1],url};
      return {available:true,version:this.pending.version,notes:typeof release.body==='string'?release.body.slice(0,12000):'',url:`https://github.com/${REPOSITORY}/releases/tag/${tag}`};
    }finally{this.busy=false;}
  }
  async download(){
    if(this.busy||!this.pending)throw Error('Check for a verified update first');this.busy=true;
    const plan={...this.pending};this.downloaded=null;
    const target=join(this.directory,plan.filename),temp=`${target}.partial`;
    try{
      await mkdir(this.directory,{recursive:true,mode:0o700});
      const response=await this.fetcher(plan.url,{signal:AbortSignal.timeout(300000)});
      const data=await bytes(response,512*1024*1024);
      if(createHash('sha256').update(data).digest('hex')!==plan.hash)throw Error('Installer checksum mismatch');
      await writeFile(temp,data,{mode:0o600});await rename(temp,target);this.downloaded={path:target,hash:plan.hash};return {version:plan.version};
    }catch(error){await unlink(temp).catch(()=>{});throw error;}finally{this.busy=false;}
  }
  async verifiedPath(){if(!this.downloaded)throw Error('Download a verified update first');const data=await readFile(this.downloaded.path);if(createHash('sha256').update(data).digest('hex')!==this.downloaded.hash){this.downloaded=null;throw Error('Installer checksum mismatch');}return this.downloaded.path;}
}
