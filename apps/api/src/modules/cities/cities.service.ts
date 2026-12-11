import type { AgencyDto, CityConfigDto } from '@ztransit/shared';
import { NotFoundError } from '../../common/errors.js';
import {
  getCityConfigInDb,
  listCityOperatorsInDb,
  listTamilNaduCitiesInDb,
} from './cities.repository.js';

export async function listTamilNaduCities(params?: {
  query?: string;
  activeOnly?: boolean;
  limit?: number;
  offset?: number;
}): Promise<{ total: number; cities: CityConfigDto[] }> {
  return listTamilNaduCitiesInDb(params);
}

export async function getTamilNaduCityById(cityId: string): Promise<CityConfigDto> {
  const city = await getCityConfigInDb(cityId);
  if (!city) {
    throw new NotFoundError(`City '${cityId}' was not found in the Tamil Nadu transit catalog.`);
  }
  return city;
}

export async function getCityOperators(cityId: string): Promise<{
  city: CityConfigDto;
  operators: AgencyDto[];
}> {
  const city = await getTamilNaduCityById(cityId);
  const operators = await listCityOperatorsInDb(city.city_id);
  return { city, operators };
}
