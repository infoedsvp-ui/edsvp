//animation list: card, fade, box3D, glide, flip, slice, pixel

$(document).ready(function () {
    $('.slideWiz').slideWiz({
        auto: true,
        speed: 5000,
        type: 'flip',
        row: 9,
        file: [{
            src: {
                main: "img/hero-01.jpg",
                cover: "img/hero-01.jpg"
            },
            title: 'Bienvenue à',
            desc: 'l’école Diocésaine Saint Vincent de Paul',
            button: {
                text: 'Se connecter',
                class: 'btn button btn-hover',
				
            }
        },
        {
            src: {
                main: "img/hero-02.jpg",
                cover: "img/hero-02.jpg"
            },
            title: '',
            desc: '',
            button: {
                text: 'Se connecter',
                class: 'btn button btn-hover',

            }
        },
        {
            src: {
                main: "img/hero-03.jpg",
                cover: "img/hero-03.jpg"
            },
            title: ' ',
            desc: ' ',
            button: {
                text: 'Se connecter',
                class: 'btn button btn-hover',

            }
        },
        {
            src: {
                main: "img/hero-04.jpg",
                cover: "img/hero-04.jpg"
            },
            title: ' ',
            desc: ' ',
            button: {
                text: 'Se connecter',
                class: 'btn button btn-hover',
            }
        }
        ]

    });
});
