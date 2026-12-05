import { useEffect, useRef, useState } from 'react'

interface SkeletonImageProps {
  src: string
  alt: string
  className?: string
  loading?: 'lazy' | 'eager'
}

/**
 * An image that shows a shimmering grey box in its place until it loads, then fades in.
 * Give the box a size with [className] (for example an aspect-ratio), or it uses 4:3.
 */
export default function SkeletonImage({ src, alt, className, loading }: SkeletonImageProps) {
  const imageRef = useRef<HTMLImageElement>(null)
  const [loaded, setLoaded] = useState(false)

  // An image from the browser cache can be complete before React attaches onLoad
  useEffect(() => {
    setLoaded(Boolean(imageRef.current?.complete && imageRef.current.naturalWidth > 0))
  }, [src])

  return (
    <span className={`skeleton-image${loaded ? ' skeleton-image--loaded' : ' skeleton'}${className ? ` ${className}` : ''}`}>
      <img ref={imageRef} src={src} alt={alt} loading={loading} onLoad={() => setLoaded(true)} onError={() => setLoaded(true)} />
    </span>
  )
}
