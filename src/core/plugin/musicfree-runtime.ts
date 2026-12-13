/** Serialized only into the CSP-restricted plugin Worker, not the app window. */
export async function installMusicFreeAdapter(core: any, source: string, manifest: any, metadata: any, parseLyrics: any): Promise<void> {
  const modules=(globalThis as any).__musicFreeModules
  if(!modules?.axios)throw new Error('MusicFree 兼容运行时未加载')
  let variables=await core.config.get()
  let axios: any
  axios=modules.axios.create({adapter:async (input:any)=>{
    const url=axios.getUri(input)
    const source=input.data
    const headers=input.headers?.toJSON?input.headers.toJSON():{...input.headers}
    let body:string|undefined
    if(source!=null){
      if(typeof source==='string')body=source
      else if(typeof URLSearchParams!=='undefined'&&source instanceof URLSearchParams){body=source.toString();if(!Object.keys(headers).some(key=>key.toLowerCase()==='content-type'))headers['Content-Type']='application/x-www-form-urlencoded'}
      else if(typeof ArrayBuffer!=='undefined'&&(source instanceof ArrayBuffer||ArrayBuffer.isView(source)))body=String(source)
      else{body=JSON.stringify(source);if(!Object.keys(headers).some(key=>key.toLowerCase()==='content-type'))headers['Content-Type']='application/json'}
    }
    // The SDK convenience HTTP client drops binary/text options. Use its same
    // permission-checked Host broker so audio probes are not decoded as JSON/text.
    const response=await core.http.request({url,permissionKey:'network',method:input.method,headers,body,
      timeoutMs:Math.min(20_000,Number(input.timeout)||12_000),
      responseType:input.responseType==='arraybuffer'?'arraybuffer':undefined,raw:input.responseType==='text'})
    const data=input.responseType==='arraybuffer'&&ArrayBuffer.isView(response.body)?new Uint8Array(response.body.buffer,response.body.byteOffset,response.body.byteLength).slice().buffer:response.body
    const result={data,status:response.status,statusText:String(response.status),headers:response.headers,config:input}
    if(input.validateStatus&&!input.validateStatus(response.status))throw Object.assign(new Error('MusicFree 请求失败：HTTP '+response.status),{response:result})
    return result
  }})
  for(const name of ['Axios','AxiosError','AxiosHeaders','CancelToken','isCancel','isAxiosError','all','spread','HttpStatusCode','VERSION','toFormData','formToJSON'])if(modules.axios[name])axios[name]=modules.axios[name]
  axios.default=axios
  const env={getUserVariables:()=>({...variables}),getMusicFreeVersion:()=> '0.6.0',getCache:async()=>null,setCache:async()=>{},removeCache:async()=>{}}
  const require=(name:string)=>{
    if(name==='axios')return axios
    if(name==='@musicfree/plugin-env')return env
    if(name==='buffer')return {Buffer:(globalThis as any).Buffer}
    if(modules[name])return modules[name]
    throw new Error('MusicFree 兼容暂不支持模块：'+name)
  }
  const module={exports:{} as any}
  new Function('module','exports','require','env','getUserVariables',source)(module,module.exports,require,env,env.getUserVariables)
  const plugin=module.exports?.default?.platform?module.exports.default:module.exports
  if(!plugin||typeof plugin.platform!=='string')throw new Error('文件没有有效 MusicFree 导出')
  if(String(plugin.version||'')!==manifest.version)throw new Error('MusicFree 文件版本与目录不一致')
  variables={...Object.fromEntries((plugin.userVariables||[]).map((v:any)=>[v.key,v.defaultValue??''])),...variables}
  const providerId=manifest.contributes.providers[0].id
  const declaredQualities=Array.isArray(plugin.supportedQualities)&&plugin.supportedQualities.length
    ? plugin.supportedQualities
    : (Array.isArray(metadata.supportedQualities)?metadata.supportedQualities:[])
  // MusicFree search types: music / album / sheet. Audiobook plugins often
  // support only album, so calling search(...,'music') returns nothing.
  const declaredSearchTypes=Array.isArray(plugin.supportedSearchType)?plugin.supportedSearchType.map(String)
    : (Array.isArray(metadata.supportedSearchType)?metadata.supportedSearchType.map(String):[])
  const searchTypes: string[]=(declaredSearchTypes.length?declaredSearchTypes:['music']).filter(Boolean)
  const title=(v:any)=>String(v?.title||v?.name||v?.songname||'未命名')
  /**
   * Playlists imported from LX/ceru files or restored from a portable library
   * only carry a provider id and LX-shaped metadata. Rebuild the MusicFree
   * song item instead of calling getMediaSource(undefined), which upstream
   * plugins report as a misleading 500/no URL error.
   */
  const resourceItem=(resource:any)=>{
    const direct=resource?.data?.musicfree
    if(direct&&typeof direct==='object')return direct
    const lx=resource?.data?.lxMusicInfo||resource?.data?.musicInfo
    const hydration=resource?.data?.hydration
    const seed:any={...(lx&&typeof lx==='object'?lx:{}),...(hydration&&typeof hydration==='object'?{
      name:hydration.title,artist:hydration.artist,album:hydration.album,durationMs:hydration.durationMs,artwork:hydration.artwork
    }: {})}
    const id=seed.id??seed.songmid??seed.songId??resource?.id
    if(id==null&&!seed.name&&!seed.songmid)return undefined
    return {...seed,id,platform:seed.platform||seed.source||providerId,...(seed.artist==null&&seed.singer!=null?{artist:seed.singer}:{})}
  }
  const hasProviderIdentity=(item:any)=>Boolean(item&&(
    item.songmid!=null||item.songMid!=null||item.songId!=null||item.hash!=null||item.bvid!=null||item.musicid!=null
  ))
  const searchItem=async(item:any)=>{
    if(typeof plugin.search!=='function'||!searchTypes.includes('music'))return undefined
    const query=[item?.name||item?.title,typeof item?.artist==='string'?item.artist:''].filter(Boolean).join(' ').trim()
    if(!query)return undefined
    try{
      const value=await plugin.search(query,1,'music')
      const data=Array.isArray(value)?value:value?.data??value?.musicList??[]
      if(!Array.isArray(data))return undefined
      const identity=String(item?.id??'')
      return data.find((entry:any)=>String(entry?.id??entry?.songmid??entry?.hash??'')===identity)||data[0]
    }catch{return undefined}
  }
  const identity=(kind:string,v:any)=>{
    const keys=kind==='track'&&Array.isArray(metadata.primaryKey)?metadata.primaryKey:[]
    if(keys.length&&keys.every((key:string)=>v[key]!=null))return keys.length===1?String(v[keys[0]]):JSON.stringify(keys.map((key:string)=>v[key]))
    return String(v?.id??v?.hash??v?.songmid??v?.topId??'')
  }
  const ref=(kind:string,v:any)=>({providerId,kind,id:identity(kind,v),pluginId:core.plugin.id,...(kind==='track'?{scope:'provider'}:{}),
    data:{musicfree:kind==='playlist'&&v&&v.platform==null?{...v,platform:providerId}:v}})
  const track=(v:any)=>({
    ref:ref('track',v), title:title(v),capabilities:typeof plugin.getMediaSource==='function'?['play']:[],
    metadata:{artists:Array.isArray(v.artist)?v.artist:[String(v.artist||v.singer||'未知歌手')],album:{title:String(v.album?.title||v.album||'')},
      durationMs:Number(v.durationMs)||Math.round((Number(v.duration)||0)*1000),artworkUrl:String(v.artwork||v.cover||v.pic||''),
      qualities:declaredQualities.length?declaredQualities:manifest.contributes.providers[0].qualities}
  })
  const list=(result:any,page=1)=>{
    const value=Array.isArray(result)?result:(Array.isArray(result?.musicList)?result.musicList:result?.data??result)
    const data=Array.isArray(value)?value:(Array.isArray(value?.musicList)?value.musicList:Array.isArray(value?.list)?value.list:[])
    if(!Array.isArray(data))throw new Error('MusicFree 接口返回了非列表结果')
    return {items:data.filter(v=>v && identity('track',v)).map(track),nextCursor:result?.isEnd===false?String(page+1):undefined}
  }
  const method=(fn:any)=>async(...args:any[])=>{variables={...variables,...await core.config.get()};return fn(...args)}
  const implementations:any={tracks:{}}
  if(typeof plugin.search==='function'&&searchTypes.includes('music'))implementations.tracks.search=method(async(request:any)=>list(await plugin.search(String(request.query||''),Number(request.cursor)||1,'music')))
  if(typeof plugin.getMediaSource==='function')implementations.tracks.resolve=method(async(resource:any,quality:string)=>{
    const map:any={'128k':'low','192k':'standard','320k':'standard','flac':'high','flac24bit':'super'}
    const requested=String(quality||'')
    // Use the runtime plugin's own quality names. Snapshot metadata can be
    // older than the downloaded file and must not decide how the tier is called.
    const tier=declaredQualities.includes(requested)||!map[requested]?requested:map[requested]
    let item=resourceItem(resource)
    if(!item)throw new Error('歌曲缺少音源标识，请回到原音源重新搜索后播放')
    if(!resource?.data?.musicfree&&!hasProviderIdentity(item))item=(await searchItem(item))||item
    const value=await plugin.getMediaSource(item,tier)
    const url=typeof value==='string'?value:value?.url
    return url?{ok:true,url,requestHeaders:value?.headers||value?.requestHeaders||{}}:{ok:false,error:{message:'该音质没有返回可播放地址'}}
  })
  implementations.tracks.artwork=method(async(resource:any)=>{
    const original=resourceItem(resource)||{}
    if(original.artwork)return original.artwork
    if(typeof plugin.getMusicInfo==='function')return (await plugin.getMusicInfo(original))?.artwork||''
    return ''
  })
  if(typeof plugin.getLyric==='function')implementations.tracks.lyrics=method(async(resource:any)=>{
    const value=await plugin.getLyric(resourceItem(resource))
    const parsed=parseLyrics({lyric:typeof value==='string'?value:value?.rawLrc||value?.lyric||'',tlyric:value?.translation||value?.tlyric||''})
    return {format:'crlyric',version:1,track:resource,offsetMs:0,...parsed}
  })
  if(typeof plugin.getTopLists==='function'){
    implementations.charts={list:method(async()=>{
      const groups=await plugin.getTopLists()
      if(!Array.isArray(groups))throw new Error('MusicFree 榜单返回格式不正确')
      const items=groups.flatMap(v=>Array.isArray(v.data)?v.data:[v])
      return {items:items.filter(v=>v?.id!=null).map(v=>({ref:ref('chart',v),title:title(v),capabilities:[],chart:{artworkUrl:String(v.artwork||''),updateFrequency:''}}))}
    })}
    if(typeof plugin.getTopListDetail==='function')implementations.charts.getTracks=method(async(resource:any,cursor:any)=>list(await plugin.getTopListDetail(resource.data?.musicfree,Number(cursor)||1),Number(cursor)||1))
  }
  const getSheet=plugin.getMusicSheetInfo
  const getAlbum=plugin.getAlbumInfo
  const flattenTags=(value:any):any[]=>{const out:any[]=[];const seen=new Set<string>();const visit=(node:any,depth:number)=>{if(depth>5||!node)return;if(Array.isArray(node)){node.forEach(v=>visit(v,depth+1));return}if(typeof node!=='object')return;const id=node.id??node.tagId??node.key;if(id!=null&&!seen.has(String(id))){seen.add(String(id));out.push(node)};['data','list','tags','categories','groups'].forEach(key=>{if(node[key])visit(node[key],depth+1)})};visit(value,0);return out}
  const unwrapList=(value:any):any[]=>{let current=value;for(let i=0;i<5;i++){if(Array.isArray(current))return current;if(!current||typeof current!=='object')return[];current=current.data??current.list??current.playlists??current.items}return[]}
  if(typeof plugin.getRecommendSheetTags==='function'&&typeof plugin.getRecommendSheetsByTag==='function'){
    implementations.playlists={
      categories:method(async()=>{
        const data=await plugin.getRecommendSheetTags()
        const tags=flattenTags(data)
        return {items:tags.map((v:any)=>({ref:ref('playlist-category',v),title:title(v),capabilities:[]}))}
      }),
      list:method(async(resource:any,cursor:any)=>{
        const value=await plugin.getRecommendSheetsByTag(resource.data?.musicfree,Number(cursor)||1)
        const data=unwrapList(value)
        if(!Array.isArray(data))throw new Error('MusicFree 推荐歌单返回格式不正确')
        return {items:data.filter(v=>v?.id!=null).map(v=>({ref:ref('playlist',v),title:title(v),capabilities:[],playlist:{artworkUrl:String(v.artwork||v.cover||v.pic||''),trackCount:Number(v.worksNum||v.musicList?.length)||0,author:String(v.artist||v.author||'')}})),nextCursor:value?.isEnd===false?String((Number(cursor)||1)+1):undefined}
      })
    }
  }
  const playlistSearchTypes=searchTypes.filter(type=>type==='album'||type==='sheet')
  if(typeof plugin.search==='function'&&playlistSearchTypes.length){
    implementations.playlists??={}
    implementations.playlists.search=method(async(request:any)=>{
      const query=String(request.query||'').trim(),page=Number(request.cursor)||1
      if(!query)return {items:[]}
      const items:any[]=[],seen=new Set<string>()
      let hasMore=false
      for(const type of playlistSearchTypes){
        const value=await plugin.search(query,page,type)
        const data=Array.isArray(value)?value:(Array.isArray(value?.data)?value.data:Array.isArray(value?.list)?value.list:[])
        if(value?.isEnd===false)hasMore=true
        for(const entry of data){
          if(!entry||entry.id==null)continue
          const key=`${type}:${entry.id}`
          if(seen.has(key))continue
          seen.add(key)
          const base=ref('playlist',entry)
          base.data={...(base.data as any||{}),mfSearchType:type}
          items.push({
            ref:base,
            title:title(entry),
            capabilities:[],
            playlist:{
              artworkUrl:String(entry.artwork||entry.cover||entry.pic||''),
              trackCount:Number(entry.worksNum||entry.musicList?.length||0)||0,
              author:String(entry.artist||entry.author||entry.narrator||'')
            }
          })
        }
      }
      return {items,nextCursor:hasMore?String(page+1):undefined}
    })
  }
  if(typeof getSheet==='function'||typeof getAlbum==='function'){
    implementations.playlists??={}
    implementations.playlists.get=method(async(resource:any,cursor:any)=>{
      const item=resource?.data?.musicfree,type=resource?.data?.mfSearchType
      const handler=type==='album'&&typeof getAlbum==='function'?getAlbum
        :(typeof getSheet==='function'?getSheet:getAlbum)
      if(typeof handler!=='function')throw new Error('该音源不支持读取专辑或歌单曲目')
      return list(await handler(item,Number(cursor)||1),Number(cursor)||1)
    })
  }
  if(typeof plugin.importMusicSheet==='function'&&manifest.contributes?.playlistImporters?.some((p:any)=>p.id==='mf-import')){
    core.playlistImporters.register('mf-import',{getTracks:method(async(input:any)=>{
      const value=await plugin.importMusicSheet(typeof input==='string'?input:input?.value||input?.url||'')
      return list(value)
    })})
  }
  core.providers.register(providerId,implementations)
}

