const CHUNK = 1024*1024, FILE_MAX = 256*CHUNK, HTML_MAX = 16*CHUNK
const digestBytes = async bytes => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('')
const fileId = (size,parts)=>digestBytes(new TextEncoder().encode(JSON.stringify([size,...parts])))
const rightId = id=>typeof id==='string' && /^[0-9a-f]{64}$/.test(id)
const describeFile = async blob=>{
  if(blob.size>FILE_MAX)throw Error('单个文件上限为 256 MiB')
  const parts=[]
  for(let i=0;i<blob.size;i+=CHUNK)parts.push(await digestBytes(await blob.slice(i,i+CHUNK).arrayBuffer()))
  return {id:await fileId(blob.size,parts),size:blob.size,parts,blob}
}
const fileLabel=bytes=>bytes>=CHUNK?(bytes/CHUNK).toFixed(1)+' MiB':bytes>=1024?Math.ceil(bytes/1024)+' KiB':bytes+' B'
const isPhoto=f=>{
  const type=(f.type||'').split(';')[0].trim().toLowerCase()
  return type!=='image/svg+xml'&&!/\.svgz?$/i.test(f.name)&&(
    /^image\/(jpeg|jpg|pjpeg|png|x-png|gif|webp|avif|heic|heif|bmp|x-ms-bmp|tiff)$/i.test(type)||
    /\.(jpe?g|png|gif|webp|avif|hei[cf]|bmp|tiff?)$/i.test(f.name))
}
// The stored MIME can be wrong in old exports. Use the bytes to determine
// which raster MIME to give the preview URL, without touching the original.
async function rasterMime(blob){
  const bytes=new Uint8Array(await blob.slice(0,128).arrayBuffer())
  const has=(offset,...signature)=>signature.every((byte,i)=>bytes[offset+i]===byte)
  const ascii=(offset,length)=>String.fromCharCode(...bytes.slice(offset,offset+length))
  if(has(0,137,80,78,71,13,10,26,10))return 'image/png'
  if(has(0,255,216,255))return 'image/jpeg'
  if(['GIF87a','GIF89a'].includes(ascii(0,6)))return 'image/gif'
  if(ascii(0,4)==='RIFF'&&ascii(8,4)==='WEBP')return 'image/webp'
  if(ascii(0,2)==='BM')return 'image/bmp'
  if(has(0,73,73,42,0)||has(0,77,77,0,42))return 'image/tiff'
  if(ascii(4,4)==='ftyp'){
    const length=new DataView(bytes.buffer).getUint32(0)
    const brands=[ascii(8,4)]
    for(let i=16;i+4<=Math.min(length,bytes.length);i+=4)brands.push(ascii(i,4))
    if(brands.some(b=>b==='avif'||b==='avis'))return 'image/avif'
    if(brands.some(b=>['heic','heix','hevc','hevx'].includes(b)))return 'image/heic'
    if(brands.some(b=>b==='mif1'||b==='msf1'))return 'image/heif'
  }
  return ''
}
const validFile=f=>f && rightId(f.id)&&Number.isSafeInteger(f.size)&&f.size>=0&&f.size<=FILE_MAX&&
  typeof f.name==='string'&&f.name.length>0&&f.name.length<=512&&typeof f.type==='string'&&f.type.length<=128
const filename=s=>s.replace(/[\x00-\x1f\x7f/:\\]/g,'_').replace(/^\.+/,'_')||'附件'

class FileVault {
  confirmed = new Set()
  fetching = new Map()
  uploading = new Map()
  constructor(lib) { this.lib = lib }

  async add(file) {
    const asset = await describeFile(file)
    await this.upload(asset)
    return {id:asset.id,size:file.size,name:filename(file.name||'附件').slice(0,512),type:(file.type||'application/octet-stream').slice(0,128)}
  }

  async uploadAsset(asset) {
    const {id,size,parts,blob}=asset
    const {stored}=await this.lib.rpc({action:'fileStart',id,size,parts})
    if (!Array.isArray(stored)) throw Error('附件未就绪')
    const present=new Set(stored)
    for (let i=0;i<parts.length;i++) {
      if(present.has(i))continue
      this.lib.setStatus('正在保存附件 '+Math.floor(i/parts.length*100)+'%')
      const bytes=blob.slice(i*CHUNK,(i+1)*CHUNK)
      if(await digestBytes(await bytes.arrayBuffer())!==parts[i])throw Error('文件已变化，请重新选择')
      await this.lib.rpc({action:'filePut',id,index:i},bytes)
    }
    await this.lib.rpc({action:'fileFinish',id})
    this.confirmed.add(id)
    this.lib.setStatus('等待保存')
  }

  upload(asset) {
    if(this.confirmed.has(asset.id))return Promise.resolve()
    if(!this.uploading.has(asset.id)){
      const job=this.uploadAsset(asset).finally(()=>this.uploading.delete(asset.id))
      this.uploading.set(asset.id,job)
    }
    return this.uploading.get(asset.id)
  }

  async prepare(doc) {
    if(doc?.kind!=='note')return doc
    if(new Blob([doc.html]).size>HTML_MAX)throw Error('笔记过大')
    for(const f of doc.files||[]){
      if(this.confirmed.has(f.id))continue
      const meta=await this.lib.rpc({action:'fileInfo',id:f.id})
      if(meta.size!==f.size)throw Error('附件未就绪')
      this.confirmed.add(f.id)
    }
    return doc
  }

  async fetchFile(file) {
    const {id,size}=file
    const meta=await this.lib.rpc({action:'fileInfo',id})
    if(meta.size!==size||!Array.isArray(meta.parts)||meta.parts.length!==Math.ceil(size/CHUNK)||await fileId(size,meta.parts)!==id)throw Error('附件校验失败')
    const blocks=[]
    for(let i=0;i<meta.parts.length;i++){
      const bytes=await this.lib.rpc({action:'fileGet',id,index:i})
      if(await digestBytes(bytes)!==meta.parts[i])throw Error('附件校验失败')
      blocks.push(new Blob([bytes]))
    }
    const blob=new Blob(blocks)
    if(blob.size!==size)throw Error('附件校验失败')
    return blob
  }

  read(file) {
    if(!this.fetching.has(file.id)){
      this.fetching.set(file.id,this.fetchFile(file).finally(()=>this.fetching.delete(file.id)))
    }
    return this.fetching.get(file.id)
  }

  async hydrate(row) {
    const doc=row?.doc
    if(!doc)return
    for(const f of doc.files||[])this.confirmed.add(f.id)
    // Existing bundle documents may refer to a separately stored body.
    if(doc.body){
      const {body}=doc
      if(!rightId(body.id)||!Number.isSafeInteger(body.size)||body.size<0||body.size>HTML_MAX)throw Error('笔记过大')
      doc.html=await (await this.fetchFile(body)).text()
      this.confirmed.add(body.id)
      delete doc.body
    }
  }
}
