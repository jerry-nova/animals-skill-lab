import test from 'node:test'
import assert from 'node:assert/strict'
import { fileAccept, imageMeta, inspect, bucketOf, imageCanPreview } from '../src/audio.js'
test('media: image formats, MIME fallback, shared quota and safe preview classification', async () => {
  for(const [ext,type] of [['png','image/png'],['jpeg','image/jpeg'],['heic',''],['tiff',''],['arw','application/octet-stream'],['psd',''],['webp','image/webp'],['xyz','image/x-custom']]){
    const a=await inspect({name:'picture.'+ext,type,size:122},0)
    assert.equal(a.duration,0)
    assert.equal(a.bytes,122)
    assert.equal(bucketOf(a),'lab-images')
    assert.match(a.image_mime,/^image\//)
  }
  assert.equal(imageMeta({type:'text/html',size:100},'jpg'),null)
  assert.equal(imageMeta({type:'image/jpeg',size:100},'mp3'),null)
  assert.equal(imageMeta({type:'image/jpeg',size:100},'../png'),null)
  assert.match(fileAccept,/image\/\*/)
  assert.equal(imageCanPreview({image_mime:'image/png'}),true)
  assert.equal(imageCanPreview({image_mime:'image/x-canon-cr3'}),false)
  assert.equal(bucketOf({ext:'mp3'}),'lab-audio')
  await assert.rejects(inspect({name:'huge.png',type:'image/png',size:50000001},0),/容量/)
  await assert.rejects(inspect({name:'photo.png',type:'image/png',size:1000},999999001),/容量/)
})
