// Reseñas reales de clientes para el carrusel del inicio
// (components/WhatsAppReviewsCarousel.tsx): capturas completas de WhatsApp,
// publicadas con autorización de cada cliente.
//
// Reglas para agregar una captura nueva en public/testimonios/:
// - Que no se vea ningún correo, contraseña ni número de teléfono
//   (difuminarlos antes de subirla).
// - JPG de 1000 px de ancho, menos de 200 KB y sin metadatos.
// - Si cambia el tamaño de la imagen, actualizar width/height.

export interface HomeReview {
  name: string;
  game: string;
  image: string;
  alt: string;
  width: number;
  height: number;
}

const W = 1000;
const H = 2047; // capturas sin la barra de estado (hora y batería)

function review(name: string, game: string, file: string): HomeReview {
  return {
    name,
    game,
    image: `/testimonios/${file}.jpg`,
    alt: `Conversación de WhatsApp con ${name}, cliente de ${game}, agradeciendo su recarga`,
    width: W,
    height: H,
  };
}

export const HOME_REVIEWS: HomeReview[] = [
  review("Diego", "eFootball", "diego"),
  review("Antoham", "eFootball", "antoham"),
  review("Kener", "Call of Duty Mobile", "kener"),
  review("Joey", "eFootball", "joey"),
  review("Tony", "eFootball", "tony"),
  review("Axgel", "eFootball", "axgel"),
  review("Angel", "eFootball", "angel"),
  review("Aquiles", "eFootball", "aquiles"),
  review("Jesús", "eFootball", "jesus"),
];
