import type { AgencyDto, CityConfigDto } from '@ztransit/shared';
import { NotFoundError } from '../../common/errors.js';
import {
  getCityConfigInDb,
  listActiveCitiesInDb,
  listCityOperatorsInDb,
} from './cities.repository.js';

export async function listTamilNaduCities(): Promise<CityConfigDto[]> {
  return listActiveCitiesInDb();
}

export async function getTamilNaduCityById(cityId: string): Promise<CityConfigDto> {
  const city = await getCityConfigInDb(cityId);
  if (!city) {
    throw new NotFoundError(`City '${cityId}' was not found among active Tamil Nadu cities.`);
  }
  return city;
}

export async function getCityOperators(cityId: string): Promise<AgencyDto[]> {
  await getTamilNaduCityById(cityId);
  return listCityOperatorsInDb(cityId);
}
