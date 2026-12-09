/* Portraits are small, self-contained JPEGs in the owning character record. */
((root)=>{
  'use strict';
  const types=new Set(['image/jpeg','image/png','image/webp']);
  const maxEncoded=24000;
  const isPortrait=value=>typeof value==='string'&&value.length<=maxEncoded&&/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(value);
  async function decode(file){
    if(typeof root.createImageBitmap==='function'){
      try{return await root.createImageBitmap(file);}catch{}
    }
    const url=URL.createObjectURL(file);
    try {
      const pic=new Image();
      pic.src=url;
      await pic.decode();
      return pic;
    } finally {URL.revokeObjectURL(url);}
  }
  async function encode(file){
    if(!file||!types.has(file.type))throw Error('Choose a JPG, PNG, or WebP image.');
    if(file.size>8*1024*1024)throw Error('Choose an image smaller than 8 MB.');
    const source=await decode(file);
    try{
      const w=source.width,h=source.height;
      if(!w||!h||w*h>28000000)throw Error('Choose a smaller image.');
      const crop=Math.min(w,h);
      const canvas=document.createElement('canvas');
      const context=canvas.getContext('2d',{alpha:false});
      for(const side of [256,208,160,128,96]){
        canvas.width=side;canvas.height=side;
        context.fillStyle='#252527';context.fillRect(0,0,side,side);
        context.drawImage(source,(w-crop)/2,(h-crop)/2,crop,crop,0,0,side,side);
        for(const quality of [.86,.74,.60,.45]){
          const result=canvas.toDataURL('image/jpeg',quality);
          if(isPortrait(result))return result;
        }
      }
      throw Error('This portrait could not be compressed safely.');
    }finally{source.close?.();}
  }
  root.KalezvestaPortraits={isPortrait,encode,maxEncoded};
})(globalThis);
